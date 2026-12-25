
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

  SELECT v.cost
    INTO v_current_cost
  FROM public.dokkan_product_variants v
  WHERE v.id = NEW.product_variant_id
    AND v.store_id = NEW.store_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid purchase movement variant';
  END IF;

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


-- Patch partial receipt to store the effective unit cost after discount.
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
    RAISE EXCEPTION 'Could not locate partial receipt movement columns; migration aborted';
  END IF;

  IF POSITION(v_old_values IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Could not locate partial receipt movement values; migration aborted';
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


-- Patch full receipt in place and preserve its original accounting behavior.
DO $migration$
DECLARE
  v_definition text;
  v_old_select text;
  v_new_select text;
  v_old_columns text;
  v_new_columns text;
  v_old_values text;
  v_new_values text;
BEGIN
  v_definition := pg_get_functiondef(
    'public.dokkan_receive_purchase(uuid)'::regprocedure
  );

  v_old_select := $oldselect$
    SELECT
      pi.id,
      pi.product_variant_id,
      (pi.quantity - pi.received_quantity) AS remaining
    FROM public.dokkan_purchase_items pi
$oldselect$;

  v_new_select := $newselect$
    SELECT
      pi.id,
      pi.product_variant_id,
      pi.quantity,
      pi.unit_cost,
      pi.discount,
      (pi.quantity - pi.received_quantity) AS remaining
    FROM public.dokkan_purchase_items pi
$newselect$;

  v_old_columns := $oldcols$
    INSERT INTO public.dokkan_inventory_movements (
      store_id,
      branch_id,
      product_variant_id,
      movement_type,
      quantity,
      reference_id,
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
      created_by
    )
$newcols$;

  v_old_values := $oldvals$
    VALUES (
      purchase_row.store_id,
      purchase_row.branch_id,
      line.product_variant_id,
      'purchase',
      line.remaining,
      p_purchase_id,
      auth.uid()
    );
$oldvals$;

  v_new_values := $newvals$
    VALUES (
      purchase_row.store_id,
      purchase_row.branch_id,
      line.product_variant_id,
      'purchase',
      line.remaining,
      ROUND(
        line.unit_cost - (line.discount / line.quantity),
        4
      ),
      p_purchase_id,
      auth.uid()
    );
$newvals$;

  IF POSITION(v_old_select IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Could not locate full receipt item query; migration aborted';
  END IF;

  IF POSITION(v_old_columns IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Could not locate full receipt movement columns; migration aborted';
  END IF;

  IF POSITION(v_old_values IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Could not locate full receipt movement values; migration aborted';
  END IF;

  v_definition := REPLACE(v_definition, v_old_select, v_new_select);
  v_definition := REPLACE(v_definition, v_old_columns, v_new_columns);
  v_definition := REPLACE(v_definition, v_old_values, v_new_values);

  IF POSITION('line.unit_cost' IN v_definition) = 0
     OR POSITION('line.discount / line.quantity' IN v_definition) = 0
     OR POSITION('balance = balance + purchase_row.total' IN v_definition) = 0
  THEN
    RAISE EXCEPTION 'Full receipt patch verification failed; migration aborted';
  END IF;

  EXECUTE v_definition;
END;
$migration$;

COMMIT;
