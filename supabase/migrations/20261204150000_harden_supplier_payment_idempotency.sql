-- ============================================================
-- Dokkan: Harden Supplier Payment
-- Target: integration/fix-to-main
--
-- 1. Validate supplier ownership.
-- 2. Protect branch-level authorization.
-- 3. Prevent idempotency key reuse across payments.
-- 4. Verify supplier balance update.
-- 5. Preserve purchase status behavior.
-- 6. Reject payments on cancelled purchases.
-- 7. Preserve payment method in audit metadata.
-- 8. Reject invalid numeric payment values.
-- ============================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.dokkan_record_supplier_payment(
  p_purchase_id uuid,
  p_amount numeric,
  payment_method text,
  p_notes text,
  p_idempotency_key text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  purchase_row public.dokkan_purchases%ROWTYPE;

  existing_id uuid;
  existing_purchase_id uuid;
  existing_amount numeric;
  existing_method text;

  new_id uuid;
  affected_rows integer;
  normalized_key text;
BEGIN
  -- 1. Validate payment input

  normalized_key := nullif(trim(p_idempotency_key), '');

  IF auth.uid() IS NULL
     OR p_purchase_id IS NULL
     OR p_amount IS NULL
     OR p_amount::text IN ('NaN', 'Infinity', '-Infinity')
     OR p_amount <= 0
     OR normalized_key IS NULL
     OR payment_method IS NULL
     OR payment_method NOT IN ('cash', 'card', 'transfer')
  THEN
    RAISE EXCEPTION 'invalid payment';
  END IF;

  -- 2. Lock purchase document

  SELECT *
  INTO purchase_row
  FROM public.dokkan_purchases
  WHERE id = p_purchase_id
  FOR UPDATE;

  IF NOT FOUND
     OR NOT private.dokkan_has_role(
       purchase_row.store_id,
       ARRAY['owner', 'admin', 'manager']
     )
     OR NOT private.dokkan_can_branch(purchase_row.branch_id)
     OR purchase_row.supplier_id IS NULL
  THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  -- 3. Validate supplier belongs to the same store

  IF NOT EXISTS (
    SELECT 1
    FROM public.dokkan_suppliers s
    WHERE s.id = purchase_row.supplier_id
      AND s.store_id = purchase_row.store_id
  ) THEN
    RAISE EXCEPTION 'invalid payment supplier';
  END IF;

  -- 4. Serialize requests using the same store/key pair

  PERFORM pg_advisory_xact_lock(
    hashtextextended(
      purchase_row.store_id::text || ':' || normalized_key,
      0
    )
  );

  -- 5. Check idempotency key reuse

  SELECT
    sp.id,
    sp.purchase_id,
    sp.amount,
    sp.payment_method
  INTO
    existing_id,
    existing_purchase_id,
    existing_amount,
    existing_method
  FROM public.dokkan_supplier_payments sp
  WHERE sp.store_id = purchase_row.store_id
    AND sp.idempotency_key = normalized_key;

  IF existing_id IS NOT NULL THEN

    IF existing_purchase_id IS DISTINCT FROM p_purchase_id
       OR existing_amount IS DISTINCT FROM p_amount
       OR existing_method IS DISTINCT FROM payment_method
    THEN
      RAISE EXCEPTION 'idempotency key conflict';
    END IF;

    RETURN existing_id;
  END IF;

  -- 6. Reject cancelled purchases

  IF purchase_row.status = 'cancelled' THEN
    RAISE EXCEPTION 'cannot pay a cancelled purchase';
  END IF;

  -- 7. Validate outstanding amount

  IF purchase_row.amount_paid IS NULL
     OR purchase_row.total IS NULL
     OR p_amount > purchase_row.total - purchase_row.amount_paid
  THEN
    RAISE EXCEPTION 'invalid payment';
  END IF;

  -- 8. Create payment record

  INSERT INTO public.dokkan_supplier_payments (
    store_id,
    supplier_id,
    purchase_id,
    amount,
    payment_method,
    notes,
    idempotency_key,
    created_by
  )
  VALUES (
    purchase_row.store_id,
    purchase_row.supplier_id,
    p_purchase_id,
    p_amount,
    payment_method,
    nullif(trim(p_notes), ''),
    normalized_key,
    auth.uid()
  )
  RETURNING id INTO new_id;

  -- 9. Update purchase paid amount and preserve receiving status

  UPDATE public.dokkan_purchases
  SET
    amount_paid = amount_paid + p_amount,
    status = CASE
      WHEN purchase_row.status IN (
        'received',
        'partially_received'
      )
        THEN purchase_row.status

      WHEN amount_paid + p_amount >= total
        THEN 'paid'

      ELSE purchase_row.status
    END
  WHERE id = p_purchase_id
    AND store_id = purchase_row.store_id;

  GET DIAGNOSTICS affected_rows = ROW_COUNT;

  IF affected_rows <> 1 THEN
    RAISE EXCEPTION 'purchase payment update failed';
  END IF;

  -- 10. Update supplier balance and verify success

  UPDATE public.dokkan_suppliers
  SET
    balance = balance - p_amount,
    updated_at = now()
  WHERE id = purchase_row.supplier_id
    AND store_id = purchase_row.store_id;

  GET DIAGNOSTICS affected_rows = ROW_COUNT;

  IF affected_rows <> 1 THEN
    RAISE EXCEPTION 'supplier balance update failed';
  END IF;

  -- 11. Record complete audit event

  INSERT INTO public.dokkan_audit_events (
    store_id,
    branch_id,
    action,
    entity_type,
    entity_id,
    actor_id,
    metadata
  )
  VALUES (
    purchase_row.store_id,
    purchase_row.branch_id,
    'supplier_payment',
    'supplier_payment',
    new_id,
    auth.uid(),
    jsonb_build_object(
      'amount', p_amount,
      'purchase_id', p_purchase_id,
      'payment_method', payment_method
    )
  );

  RETURN new_id;
END;
$function$;

COMMIT;