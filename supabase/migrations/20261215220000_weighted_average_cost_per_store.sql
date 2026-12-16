
BEGIN;

-- Dokkan: store-wide weighted average cost.
-- Existing variant.cost is retained as the baseline cost for
-- the stock already on hand. Quantities remain branch-specific.

ALTER TABLE public.dokkan_inventory_movements
  ADD COLUMN IF NOT EXISTS unit_cost numeric(14,4);

CREATE OR REPLACE FUNCTION private.dokkan_update_variant_average_cost_from_purchase()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_current_cost numeric(14,2);
  v_previous_stock numeric(14,3);
  v_new_average numeric(14,2);
BEGIN
  IF NEW.movement_type <> 'purchase' THEN
    RETURN NEW;
  END IF;

  IF NEW.unit_cost IS NULL
     OR NEW.unit_cost < 0
     OR NEW.unit_cost::text IN ('NaN', 'Infinity', '-Infinity')
     OR NEW.quantity IS NULL
     OR NEW.quantity <= 0
     OR NEW.quantity::text IN ('NaN', 'Infinity', '-Infinity')
  THEN
    RAISE EXCEPTION 'invalid purchase movement cost';
  END IF;

  -- Serialize all cost updates for this variant across the store.
  SELECT v.cost
    INTO v_current_cost
  FROM public.dokkan_product_variants v
  WHERE v.id = NEW.product_variant_id
    AND v.store_id = NEW.store_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid purchase movement variant';
  END IF;

  -- Store-wide stock before this incoming purchase movement.
  SELECT COALESCE(SUM(
    CASE
      WHEN m.movement_type IN ('opening', 'purchase', 'return', 'transfer_in')
        THEN m.quantity
      WHEN m.movement_type IN ('sale', 'transfer_out', 'damage', 'return_damaged')
        THEN -m.quantity
      WHEN m.movement_type = 'adjustment'
        THEN m.quantity
      ELSE 0
    END
  ), 0)
  INTO v_previous_stock
  FROM public.dokkan_inventory_movements m
  WHERE m.store_id = NEW.store_id
    AND m.product_variant_id = NEW.product_variant_id
    AND m.id <> NEW.id;

  IF v_previous_stock < 0 THEN
    RAISE EXCEPTION 'negative store inventory before purchase receipt';
  END IF;

  IF v_previous_stock = 0 THEN
    v_new_average := ROUND(NEW.unit_cost, 2);
  ELSE
    v_new_average := ROUND(
      (
        v_previous_stock * COALESCE(v_current_cost, 0)
        + NEW.quantity * NEW.unit_cost
      ) / (v_previous_stock + NEW.quantity),
      2
    );
  END IF;

  UPDATE public.dokkan_product_variants
  SET cost = v_new_average,
      updated_at = now()
  WHERE id = NEW.product_variant_id
    AND store_id = NEW.store_id;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS dokkan_purchase_weighted_average_cost
  ON public.dokkan_inventory_movements;

CREATE TRIGGER dokkan_purchase_weighted_average_cost
AFTER INSERT ON public.dokkan_inventory_movements
FOR EACH ROW
WHEN (NEW.movement_type = 'purchase')
EXECUTE FUNCTION private.dokkan_update_variant_average_cost_from_purchase();


-- Extend the current partial receipt implementation without replacing
-- its validation, access checks, idempotency, supplier balance, or audit logic.
DO $migration$
DECLARE
  v_definition text;
  v_old_columns text;
  v_new_columns text;
  v_old_values text;
  v_new_values text;
BEGIN
  v_definition := pg_get_functiondef(
    'public.dokkan_receive_purchase_partial(uuid,jsonb,text)'::regprocedure
  );

  v_old_columns := $oldcols$
    INSERT INTO public.dokkan_inventory_movements (
      store_id,
      branch_id,
      product_variant_id,
      movement_type,
      quantity,
      reference_id,
      note,
      created_by
    )
$oldcols$;

  v_new_columns := $newcols$
    INSERT INTO public.dokkan_inventory_movements (
      store_id,
      branch_id,
      product_variant_id,
      movement_type,
      quantity,
      unit_cost,
      reference_id,
      note,
      created_by
    )
$newcols$;

  v_old_values := $oldvals$
    VALUES (
      purchase_row.store_id,
      purchase_row.branch_id,
      v_line.product_variant_id,
      'purchase',
      v_requested_quantity,
      p_purchase_id,
$oldvals$;

  v_new_values := $newvals$
    VALUES (
      purchase_row.store_id,
      purchase_row.branch_id,
      v_line.product_variant_id,
      'purchase',
      v_requested_quantity,
      ROUND(
        v_line.unit_cost - (v_line.discount / v_line.quantity),
        4
      ),
      p_purchase_id,
$newvals$;

  IF POSITION(v_old_columns IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Could not locate purchase movement column block; migration aborted';
  END IF;

  IF POSITION(v_old_values IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Could not locate purchase movement values block; migration aborted';
  END IF;

  v_definition := REPLACE(v_definition, v_old_columns, v_new_columns);
  v_definition := REPLACE(v_definition, v_old_values, v_new_values);

  IF POSITION('unit_cost,' IN v_definition) = 0
     OR POSITION('v_line.discount / v_line.quantity' IN v_definition) = 0
  THEN
    RAISE EXCEPTION 'Partial receipt patch verification failed; migration aborted';
  END IF;

  EXECUTE v_definition;
END;
$migration$;


-- Make full receipt use the same validated, idempotent partial-receipt path.
CREATE OR REPLACE FUNCTION public.dokkan_receive_purchase(p_purchase_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  purchase_row public.dokkan_purchases%ROWTYPE;
  v_items jsonb;
  v_receipt_key text;
BEGIN
  IF auth.uid() IS NULL OR p_purchase_id IS NULL THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  SELECT *
    INTO purchase_row
  FROM public.dokkan_purchases
  WHERE id = p_purchase_id
  FOR UPDATE;

  IF NOT FOUND
     OR NOT private.dokkan_has_role(
       purchase_row.store_id,
       ARRAY['owner', 'admin', 'manager', 'stock_manager']
     )
     OR NOT private.dokkan_can_branch(purchase_row.branch_id)
     OR NOT EXISTS (
       SELECT 1
       FROM public.dokkan_branches b
       WHERE b.id = purchase_row.branch_id
         AND b.store_id = purchase_row.store_id
         AND b.status = 'active'
     )
  THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  IF purchase_row.status = 'received' THEN
    RETURN;
  END IF;

  IF purchase_row.status = 'cancelled' THEN
    RAISE EXCEPTION 'invalid purchase status';
  END IF;

  SELECT jsonb_agg(
    jsonb_build_object(
      'purchase_item_id', pi.id,
      'quantity', pi.quantity - pi.received_quantity
    )
    ORDER BY pi.product_variant_id, pi.id
  )
  INTO v_items
  FROM public.dokkan_purchase_items pi
  WHERE pi.purchase_id = p_purchase_id
    AND pi.quantity > pi.received_quantity;

  IF v_items IS NULL THEN
    RAISE EXCEPTION 'no remaining purchase items';
  END IF;

  v_receipt_key := 'full-receipt-' || gen_random_uuid()::text;

  PERFORM public.dokkan_receive_purchase_partial(
    p_purchase_id,
    v_items,
    v_receipt_key
  );
END;
$function$;

COMMIT;
