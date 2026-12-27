
-- Harden purchase creation with store-scoped idempotency.
-- Target: integration/fix-to-main.
-- This migration is NOT applied to any Supabase project by this file.

BEGIN;

ALTER TABLE public.dokkan_purchases
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS request_fingerprint text;

CREATE UNIQUE INDEX IF NOT EXISTS
  dokkan_purchases_store_idempotency_key_uidx
ON public.dokkan_purchases (store_id, idempotency_key)
WHERE idempotency_key IS NOT NULL;

CREATE OR REPLACE FUNCTION public.dokkan_create_purchase(
  p_store_id uuid,
  p_branch_id uuid,
  p_supplier_id uuid,
  p_items jsonb,
  p_notes text,
  p_idempotency_key text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  new_id uuid;
  existing_id uuid;
  item jsonb;
  item_variant uuid;
  item_qty numeric;
  item_cost numeric;
  item_discount numeric;
  purchase_total numeric := 0;
  normalized_key text;
  normalized_notes text;
  request_hash text;
  request_payload text;
BEGIN
  IF auth.uid() IS NULL
     OR p_store_id IS NULL
     OR p_branch_id IS NULL THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  normalized_key := NULLIF(trim(p_idempotency_key), '');

  IF normalized_key IS NULL
     OR length(normalized_key) > 200 THEN
    RAISE EXCEPTION 'invalid idempotency key';
  END IF;

  normalized_notes := NULLIF(trim(p_notes), '');

  IF NOT private.dokkan_has_role(
    p_store_id,
    ARRAY['owner','admin','manager','stock_manager']
  ) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  IF NOT private.dokkan_can_branch(p_branch_id)
     OR NOT EXISTS (
       SELECT 1
       FROM public.dokkan_branches
       WHERE id = p_branch_id
         AND store_id = p_store_id
         AND status = 'active'
     ) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  IF p_supplier_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1
       FROM public.dokkan_suppliers
       WHERE id = p_supplier_id
         AND store_id = p_store_id
         AND status = 'active'
     ) THEN
    RAISE EXCEPTION 'invalid supplier';
  END IF;

  IF p_items IS NULL
     OR jsonb_typeof(p_items) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_items) = 0
     OR jsonb_array_length(p_items) > 500 THEN
    RAISE EXCEPTION 'invalid purchase items';
  END IF;

  request_payload :=
    auth.uid()::text || '|' ||
    p_store_id::text || '|' ||
    p_branch_id::text || '|' ||
    COALESCE(p_supplier_id::text, '') || '|' ||
    COALESCE(normalized_notes, '') || '|' ||
    p_items::text;

  request_hash := pg_catalog.md5(request_payload);

  -- Serialize attempts using the same store and idempotency key.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      p_store_id::text || ':' || normalized_key,
      0
    )
  );

  SELECT id, request_fingerprint
  INTO existing_id, request_hash
  FROM public.dokkan_purchases
  WHERE store_id = p_store_id
    AND idempotency_key = normalized_key
  LIMIT 1;

  IF existing_id IS NOT NULL THEN
    IF request_hash IS DISTINCT FROM
       pg_catalog.md5(request_payload) THEN
      RAISE EXCEPTION 'idempotency key payload mismatch';
    END IF;

    RETURN existing_id;
  END IF;

  -- Validate every purchase item before creating the invoice.
  FOR item IN
    SELECT value
    FROM jsonb_array_elements(p_items)
  LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'invalid purchase item';
    END IF;

    item_variant := (item->>'variant_id')::uuid;
    item_qty := (item->>'quantity')::numeric;
    item_cost := (item->>'unit_cost')::numeric;
    item_discount := COALESCE(
      (item->>'discount')::numeric,
      0
    );

    IF item_variant IS NULL
       OR item_qty IS NULL
       OR item_cost IS NULL
       OR item_discount IS NULL
       OR item_qty::text IN ('NaN','Infinity','-Infinity')
       OR item_cost::text IN ('NaN','Infinity','-Infinity')
       OR item_discount::text IN ('NaN','Infinity','-Infinity')
       OR item_qty <= 0
       OR item_cost < 0
       OR item_discount < 0
       OR item_discount > item_qty * item_cost
       OR NOT EXISTS (
         SELECT 1
         FROM public.dokkan_product_variants v
         WHERE v.id = item_variant
           AND v.store_id = p_store_id
       ) THEN
      RAISE EXCEPTION 'invalid purchase item';
    END IF;

    purchase_total :=
      purchase_total +
      (item_qty * item_cost) -
      item_discount;

    IF purchase_total::text IN ('NaN','Infinity','-Infinity') THEN
      RAISE EXCEPTION 'invalid purchase total';
    END IF;
  END LOOP;

  INSERT INTO public.dokkan_purchases (
    store_id,
    branch_id,
    supplier_id,
    notes,
    total,
    created_by,
    idempotency_key,
    request_fingerprint
  )
  VALUES (
    p_store_id,
    p_branch_id,
    p_supplier_id,
    normalized_notes,
    purchase_total,
    auth.uid(),
    normalized_key,
    pg_catalog.md5(request_payload)
  )
  RETURNING id INTO new_id;

  FOR item IN
    SELECT value
    FROM jsonb_array_elements(p_items)
  LOOP
    INSERT INTO public.dokkan_purchase_items (
      purchase_id,
      product_variant_id,
      quantity,
      unit_cost,
      discount
    )
    VALUES (
      new_id,
      (item->>'variant_id')::uuid,
      (item->>'quantity')::numeric,
      (item->>'unit_cost')::numeric,
      COALESCE((item->>'discount')::numeric, 0)
    );
  END LOOP;

  INSERT INTO public.dokkan_audit_events (
    store_id,
    branch_id,
    action,
    entity_type,
    entity_id,
    actor_id
  )
  VALUES (
    p_store_id,
    p_branch_id,
    'create',
    'purchase',
    new_id,
    auth.uid()
  );

  RETURN new_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.dokkan_create_purchase(
  uuid, uuid, uuid, jsonb, text, text
) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.dokkan_create_purchase(
  uuid, uuid, uuid, jsonb, text, text
) FROM anon;

GRANT EXECUTE ON FUNCTION public.dokkan_create_purchase(
  uuid, uuid, uuid, jsonb, text, text
) TO authenticated;

GRANT EXECUTE ON FUNCTION public.dokkan_create_purchase(
  uuid, uuid, uuid, jsonb, text, text
) TO service_role;

COMMIT;
