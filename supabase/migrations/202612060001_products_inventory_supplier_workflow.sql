BEGIN;

-- =========================================================
-- DOKKAN: PRODUCT + SUPPLIER + BRANCH STOCK WORKFLOW
-- Additive migration. Existing RPCs remain unchanged.
-- =========================================================


-- ---------------------------------------------------------
-- 1) CREATE PRODUCT WITH SUPPLIER, VARIANTS AND INITIAL STOCK
-- ---------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dokkan_create_product_with_stock(
  p_store_id uuid,
  p_branch_id uuid,
  p_supplier_id uuid,
  p_product_name text,
  p_product_category text,
  p_product_brand text,
  p_variants jsonb,
  p_pin_token_hash text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_product_id uuid;
  v_variant jsonb;
  v_variant_id uuid;
  v_variant_count integer := 0;
  v_price numeric;
  v_cost numeric;
  v_quantity numeric;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  PERFORM private.dokkan_require_store_section_pin_session(
    p_store_id,
    p_pin_token_hash
  );

  IF p_store_id IS NULL
     OR p_branch_id IS NULL
     OR p_supplier_id IS NULL
     OR NOT private.dokkan_has_role(
       p_store_id,
       ARRAY['owner','admin','manager','stock_manager']
     )
  THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  IF NULLIF(BTRIM(p_product_name), '') IS NULL
     OR NULLIF(BTRIM(p_product_category), '') IS NULL
     OR p_variants IS NULL
     OR jsonb_typeof(p_variants) IS DISTINCT FROM 'array'
  THEN
    RAISE EXCEPTION 'invalid product';
  END IF;

  IF jsonb_array_length(p_variants) < 1
     OR jsonb_array_length(p_variants) > 200
  THEN
    RAISE EXCEPTION 'invalid variants';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.dokkan_suppliers s
    WHERE s.id = p_supplier_id
      AND s.store_id = p_store_id
      AND s.status = 'active'
  ) THEN
    RAISE EXCEPTION 'invalid supplier';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.dokkan_branches b
    WHERE b.id = p_branch_id
      AND b.store_id = p_store_id
      AND b.status = 'active'
  ) THEN
    RAISE EXCEPTION 'invalid branch';
  END IF;

  IF NOT private.dokkan_can_branch(p_branch_id) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  INSERT INTO public.dokkan_products (
    store_id,
    supplier_id,
    name,
    category,
    brand
  )
  VALUES (
    p_store_id,
    p_supplier_id,
    BTRIM(p_product_name),
    BTRIM(p_product_category),
    NULLIF(BTRIM(p_product_brand), '')
  )
  RETURNING id INTO v_product_id;

  FOR v_variant IN
    SELECT item
    FROM jsonb_array_elements(p_variants) AS items(item)
  LOOP
    IF jsonb_typeof(v_variant) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'invalid variant';
    END IF;

    v_price := NULLIF(v_variant->>'price', '')::numeric;
    v_cost := NULLIF(v_variant->>'cost', '')::numeric;
    v_quantity := COALESCE(
      NULLIF(v_variant->>'quantity', '')::numeric,
      0
    );

    IF NULLIF(BTRIM(v_variant->>'sku'), '') IS NULL
       OR v_price IS NULL
       OR v_cost IS NULL
       OR v_price < 0
       OR v_cost < 0
       OR v_quantity < 0
       OR v_price::text IN ('NaN','Infinity','-Infinity')
       OR v_cost::text IN ('NaN','Infinity','-Infinity')
       OR v_quantity::text IN ('NaN','Infinity','-Infinity')
    THEN
      RAISE EXCEPTION 'invalid variant';
    END IF;

    INSERT INTO public.dokkan_product_variants (
      store_id,
      product_id,
      sku,
      barcode,
      size,
      color,
      price,
      cost
    )
    VALUES (
      p_store_id,
      v_product_id,
      BTRIM(v_variant->>'sku'),
      NULLIF(BTRIM(v_variant->>'barcode'), ''),
      NULLIF(BTRIM(v_variant->>'size'), ''),
      NULLIF(BTRIM(v_variant->>'color'), ''),
      v_price,
      v_cost
    )
    RETURNING id INTO v_variant_id;

    IF v_quantity > 0 THEN
      INSERT INTO public.dokkan_inventory_movements (
        store_id,
        branch_id,
        product_variant_id,
        movement_type,
        quantity,
        note,
        created_by
      )
      VALUES (
        p_store_id,
        p_branch_id,
        v_variant_id,
        'opening',
        v_quantity,
        'Initial stock entered while creating product',
        auth.uid()
      );
    END IF;

    v_variant_count := v_variant_count + 1;
  END LOOP;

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
    p_store_id,
    p_branch_id,
    'create',
    'product',
    v_product_id,
    auth.uid(),
    jsonb_build_object(
      'supplier_id', p_supplier_id,
      'variant_count', v_variant_count,
      'initial_branch_id', p_branch_id
    )
  );

  RETURN v_product_id;
END;
$function$;


-- ---------------------------------------------------------
-- 2) UPDATE PRODUCT DETAILS AND SUPPLIER
-- ---------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dokkan_update_product_with_supplier(
  p_product_id uuid,
  p_product_name text,
  p_product_category text,
  p_product_brand text,
  p_product_status text,
  p_supplier_id uuid,
  p_pin_token_hash text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  SELECT store_id
  INTO v_store_id
  FROM public.dokkan_products
  WHERE id = p_product_id;

  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'product not found';
  END IF;

  PERFORM private.dokkan_require_store_section_pin_session(
    v_store_id,
    p_pin_token_hash
  );

  IF NOT private.dokkan_has_role(
    v_store_id,
    ARRAY['owner','admin','manager','stock_manager']
  ) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  IF NULLIF(BTRIM(p_product_name), '') IS NULL
     OR NULLIF(BTRIM(p_product_category), '') IS NULL
     OR p_product_status NOT IN ('active','inactive')
     OR p_supplier_id IS NULL
  THEN
    RAISE EXCEPTION 'invalid product';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.dokkan_suppliers
    WHERE id = p_supplier_id
      AND store_id = v_store_id
      AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'invalid supplier';
  END IF;

  UPDATE public.dokkan_products
  SET
    name = BTRIM(p_product_name),
    category = BTRIM(p_product_category),
    brand = NULLIF(BTRIM(p_product_brand), ''),
    status = p_product_status,
    supplier_id = p_supplier_id,
    updated_at = now()
  WHERE id = p_product_id;

  INSERT INTO public.dokkan_audit_events (
    store_id,
    action,
    entity_type,
    entity_id,
    actor_id,
    metadata
  )
  VALUES (
    v_store_id,
    'update',
    'product',
    p_product_id,
    auth.uid(),
    jsonb_build_object('supplier_id', p_supplier_id)
  );
END;
$function$;


-- ---------------------------------------------------------
-- 3) ADD A NEW VARIANT TO AN EXISTING PRODUCT
-- ---------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dokkan_add_product_variant_with_stock(
  p_product_id uuid,
  p_branch_id uuid,
  p_variant jsonb,
  p_pin_token_hash text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store_id uuid;
  v_variant_id uuid;
  v_price numeric;
  v_cost numeric;
  v_quantity numeric;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  SELECT store_id
  INTO v_store_id
  FROM public.dokkan_products
  WHERE id = p_product_id;

  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'product not found';
  END IF;

  PERFORM private.dokkan_require_store_section_pin_session(
    v_store_id,
    p_pin_token_hash
  );

  IF NOT private.dokkan_has_role(
    v_store_id,
    ARRAY['owner','admin','manager','stock_manager']
  ) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  IF p_variant IS NULL
     OR jsonb_typeof(p_variant) IS DISTINCT FROM 'object'
  THEN
    RAISE EXCEPTION 'invalid variant';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.dokkan_branches
    WHERE id = p_branch_id
      AND store_id = v_store_id
      AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'invalid branch';
  END IF;

  IF NOT private.dokkan_can_branch(p_branch_id) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  v_price := NULLIF(p_variant->>'price', '')::numeric;
  v_cost := NULLIF(p_variant->>'cost', '')::numeric;
  v_quantity := COALESCE(
    NULLIF(p_variant->>'quantity', '')::numeric,
    0
  );

  IF NULLIF(BTRIM(p_variant->>'sku'), '') IS NULL
     OR v_price IS NULL
     OR v_cost IS NULL
     OR v_price < 0
     OR v_cost < 0
     OR v_quantity < 0
     OR v_price::text IN ('NaN','Infinity','-Infinity')
     OR v_cost::text IN ('NaN','Infinity','-Infinity')
     OR v_quantity::text IN ('NaN','Infinity','-Infinity')
  THEN
    RAISE EXCEPTION 'invalid variant';
  END IF;

  INSERT INTO public.dokkan_product_variants (
    store_id,
    product_id,
    sku,
    barcode,
    size,
    color,
    price,
    cost
  )
  VALUES (
    v_store_id,
    p_product_id,
    BTRIM(p_variant->>'sku'),
    NULLIF(BTRIM(p_variant->>'barcode'), ''),
    NULLIF(BTRIM(p_variant->>'size'), ''),
    NULLIF(BTRIM(p_variant->>'color'), ''),
    v_price,
    v_cost
  )
  RETURNING id INTO v_variant_id;

  IF v_quantity > 0 THEN
    INSERT INTO public.dokkan_inventory_movements (
      store_id,
      branch_id,
      product_variant_id,
      movement_type,
      quantity,
      note,
      created_by
    )
    VALUES (
      v_store_id,
      p_branch_id,
      v_variant_id,
      'opening',
      v_quantity,
      'Initial stock entered while adding product variant',
      auth.uid()
    );
  END IF;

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
    'create',
    'product_variant',
    v_variant_id,
    auth.uid(),
    jsonb_build_object(
      'product_id', p_product_id,
      'initial_quantity', v_quantity
    )
  );

  RETURN v_variant_id;
END;
$function$;


-- ---------------------------------------------------------
-- 4) SET THE FINAL STOCK QUANTITY FOR A VARIANT IN A BRANCH
-- The function records only the difference as an adjustment.
-- Existing sales, purchases, returns and transfers remain intact.
-- ---------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dokkan_set_variant_branch_stock(
  p_branch_id uuid,
  p_variant_id uuid,
  p_target_quantity numeric,
  p_note text,
  p_pin_token_hash text
)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store_id uuid;
  v_current_quantity numeric := 0;
  v_delta numeric := 0;
  v_locked_variant_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  SELECT store_id
  INTO v_store_id
  FROM public.dokkan_product_variants
  WHERE id = p_variant_id
  FOR UPDATE;

  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'variant not found';
  END IF;

  PERFORM private.dokkan_require_store_section_pin_session(
    v_store_id,
    p_pin_token_hash
  );

  IF NOT private.dokkan_has_role(
    v_store_id,
    ARRAY['owner','admin','manager','stock_manager']
  ) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  IF p_target_quantity IS NULL
     OR p_target_quantity < 0
     OR p_target_quantity::text IN ('NaN','Infinity','-Infinity')
  THEN
    RAISE EXCEPTION 'invalid quantity';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.dokkan_branches
    WHERE id = p_branch_id
      AND store_id = v_store_id
      AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'invalid branch';
  END IF;

  IF NOT private.dokkan_can_branch(p_branch_id) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  SELECT id
  INTO v_locked_variant_id
  FROM public.dokkan_product_variants
  WHERE id = p_variant_id
    AND store_id = v_store_id
  FOR UPDATE;

  IF v_locked_variant_id IS NULL THEN
    RAISE EXCEPTION 'variant not found';
  END IF;

  SELECT COALESCE(
    SUM(
      CASE movement_type
        WHEN 'opening' THEN quantity
        WHEN 'purchase' THEN quantity
        WHEN 'return' THEN quantity
        WHEN 'transfer_in' THEN quantity
        WHEN 'sale' THEN -quantity
        WHEN 'transfer_out' THEN -quantity
        WHEN 'damage' THEN -quantity
        WHEN 'adjustment' THEN quantity
        ELSE 0
      END
    ),
    0
  )
  INTO v_current_quantity
  FROM public.dokkan_inventory_movements
  WHERE store_id = v_store_id
    AND branch_id = p_branch_id
    AND product_variant_id = p_variant_id;

  v_delta := p_target_quantity - v_current_quantity;

  IF v_delta <> 0 THEN
    INSERT INTO public.dokkan_inventory_movements (
      store_id,
      branch_id,
      product_variant_id,
      movement_type,
      quantity,
      note,
      created_by
    )
    VALUES (
      v_store_id,
      p_branch_id,
      p_variant_id,
      'adjustment',
      v_delta,
      COALESCE(
        NULLIF(BTRIM(p_note), ''),
        'Stock quantity updated from product management'
      ),
      auth.uid()
    );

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
      'inventory_quantity_updated',
      'product_variant',
      p_variant_id,
      auth.uid(),
      jsonb_build_object(
        'old_quantity', v_current_quantity,
        'new_quantity', p_target_quantity,
        'difference', v_delta
      )
    );
  END IF;

  RETURN p_target_quantity;
END;
$function$;


-- ---------------------------------------------------------
-- 5) FUNCTION PERMISSIONS
-- ---------------------------------------------------------

REVOKE ALL ON FUNCTION public.dokkan_create_product_with_stock(
  uuid, uuid, uuid, text, text, text, jsonb, text
) FROM PUBLIC, anon;

REVOKE ALL ON FUNCTION public.dokkan_update_product_with_supplier(
  uuid, text, text, text, text, uuid, text
) FROM PUBLIC, anon;

REVOKE ALL ON FUNCTION public.dokkan_add_product_variant_with_stock(
  uuid, uuid, jsonb, text
) FROM PUBLIC, anon;

REVOKE ALL ON FUNCTION public.dokkan_set_variant_branch_stock(
  uuid, uuid, numeric, text, text
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.dokkan_create_product_with_stock(
  uuid, uuid, uuid, text, text, text, jsonb, text
) TO authenticated;

GRANT EXECUTE ON FUNCTION public.dokkan_update_product_with_supplier(
  uuid, text, text, text, text, uuid, text
) TO authenticated;

GRANT EXECUTE ON FUNCTION public.dokkan_add_product_variant_with_stock(
  uuid, uuid, jsonb, text
) TO authenticated;

GRANT EXECUTE ON FUNCTION public.dokkan_set_variant_branch_stock(
  uuid, uuid, numeric, text, text
) TO authenticated;


COMMIT;