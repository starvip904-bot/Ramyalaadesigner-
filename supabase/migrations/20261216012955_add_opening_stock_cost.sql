
BEGIN;

-- =========================================================
-- DOKKAN: OPENING STOCK WITH OPTIONAL UNIT COST
-- Records initial stock and its cost separately from
-- normal inventory adjustments.
-- =========================================================

CREATE OR REPLACE FUNCTION public.dokkan_record_opening_stock_with_cost(
  p_branch_id uuid,
  p_variant_id uuid,
  p_quantity numeric,
  p_unit_cost numeric DEFAULT 0,
  p_note text DEFAULT NULL,
  p_pin_token_hash text DEFAULT NULL
)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store_id uuid;
  v_current_cost numeric(14,2);
  v_previous_stock numeric(14,3) := 0;
  v_new_average numeric(14,2);
  v_movement_id uuid;
BEGIN
  -- Authentication
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  -- Lock the variant and resolve its store.
  SELECT
    v.store_id,
    v.cost
  INTO
    v_store_id,
    v_current_cost
  FROM public.dokkan_product_variants v
  WHERE v.id = p_variant_id
  FOR UPDATE;

  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'variant not found';
  END IF;

  -- Require the store PIN.
  PERFORM private.dokkan_require_store_section_pin_session(
    v_store_id,
    p_pin_token_hash
  );

  -- Authorization.
  IF NOT private.dokkan_has_role(
    v_store_id,
    ARRAY['owner','admin','manager','stock_manager']
  ) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  -- Validate quantity.
  IF p_quantity IS NULL
     OR p_quantity <= 0
     OR p_quantity::text IN ('NaN','Infinity','-Infinity')
  THEN
    RAISE EXCEPTION 'invalid opening quantity';
  END IF;

  -- Validate optional opening unit cost.
  IF p_unit_cost IS NULL
     OR p_unit_cost < 0
     OR p_unit_cost::text IN ('NaN','Infinity','-Infinity')
  THEN
    RAISE EXCEPTION 'invalid opening unit cost';
  END IF;

  -- Validate branch belongs to the same store.
  IF NOT EXISTS (
    SELECT 1
    FROM public.dokkan_branches b
    WHERE b.id = p_branch_id
      AND b.store_id = v_store_id
      AND b.status = 'active'
  ) THEN
    RAISE EXCEPTION 'invalid branch';
  END IF;

  IF NOT private.dokkan_can_branch(p_branch_id) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  -- Opening balances must be recorded before normal
  -- operational movements begin for this variant.
  -- Multiple branch opening entries are allowed.
  IF EXISTS (
    SELECT 1
    FROM public.dokkan_inventory_movements m
    WHERE m.store_id = v_store_id
      AND m.product_variant_id = p_variant_id
      AND m.movement_type <> 'opening'
  ) THEN
    RAISE EXCEPTION
      'opening stock cannot be added after operational movements';
  END IF;

  -- Prevent duplicate opening entries for the same
  -- variant and branch.
  IF EXISTS (
    SELECT 1
    FROM public.dokkan_inventory_movements m
    WHERE m.store_id = v_store_id
      AND m.branch_id = p_branch_id
      AND m.product_variant_id = p_variant_id
      AND m.movement_type = 'opening'
  ) THEN
    RAISE EXCEPTION
      'opening stock already recorded for this branch';
  END IF;

  -- Calculate existing store-wide opening quantity.
  SELECT COALESCE(SUM(m.quantity), 0)
  INTO v_previous_stock
  FROM public.dokkan_inventory_movements m
  WHERE m.store_id = v_store_id
    AND m.product_variant_id = p_variant_id
    AND m.movement_type = 'opening';

  -- Calculate the new store-wide weighted average.
  IF v_previous_stock = 0 THEN
    v_new_average := ROUND(p_unit_cost, 2);
  ELSE
    v_new_average := ROUND(
      (
        v_previous_stock * COALESCE(v_current_cost, 0)
        + p_quantity * p_unit_cost
      ) / (v_previous_stock + p_quantity),
      2
    );
  END IF;

  -- Record opening movement with its unit cost.
  INSERT INTO public.dokkan_inventory_movements (
    store_id,
    branch_id,
    product_variant_id,
    movement_type,
    quantity,
    unit_cost,
    note,
    created_by
  )
  VALUES (
    v_store_id,
    p_branch_id,
    p_variant_id,
    'opening',
    p_quantity,
    ROUND(p_unit_cost, 4),
    COALESCE(
      NULLIF(BTRIM(p_note), ''),
      'Opening stock with initial unit cost'
    ),
    auth.uid()
  )
  RETURNING id INTO v_movement_id;

  -- Update the store-wide average cost.
  UPDATE public.dokkan_product_variants
  SET
    cost = v_new_average,
    updated_at = now()
  WHERE id = p_variant_id
    AND store_id = v_store_id;

  -- Audit log.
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
    v_store_id,
    p_branch_id,
    'opening_stock_recorded',
    'product_variant',
    p_variant_id,
    auth.uid(),
    jsonb_build_object(
      'movement_id', v_movement_id,
      'quantity', p_quantity,
      'unit_cost', ROUND(p_unit_cost, 4),
      'previous_store_quantity', v_previous_stock,
      'new_average_cost', v_new_average
    )
  );

  RETURN v_new_average;
END;
$function$;

-- Explicit function permissions.
REVOKE ALL ON FUNCTION
  public.dokkan_record_opening_stock_with_cost(
    uuid, uuid, numeric, numeric, text, text
  )
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.dokkan_record_opening_stock_with_cost(
    uuid, uuid, numeric, numeric, text, text
  )
TO authenticated;

COMMIT;
