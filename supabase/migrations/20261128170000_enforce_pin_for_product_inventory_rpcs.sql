
-- ============================================================
-- Dokkan: Enforce Store PIN for Product and Inventory RPCs
-- Target: DOKKAN-ATTENDANCE-TEST ONLY
--
-- This migration:
-- 1. Adds PIN-protected overloads for product mutations.
-- 2. Adds a PIN-protected overload for manual stock movements.
-- 3. Revokes direct authenticated execution of legacy overloads.
-- 4. Preserves the existing business logic and role checks.
-- 5. Preserves the PIN-protected initial-stock function.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- Preflight: ensure the expected legacy functions exist.
-- ------------------------------------------------------------

DO $preflight$
DECLARE
  v_signature text;
BEGIN
  FOREACH v_signature IN ARRAY ARRAY[
    'public.dokkan_create_product(uuid,text,text,text,text,text,text,text,numeric,numeric)',
    'public.dokkan_create_product_with_variants(uuid,text,text,text,jsonb)',
    'public.dokkan_add_product_variant(uuid,uuid,text,text,text,text,numeric,numeric)',
    'public.dokkan_update_product_variant(uuid,text,text,text,text,numeric,numeric)',
    'public.dokkan_update_product(uuid,text,text,text,text)',
    'public.dokkan_record_inventory_movement(uuid,uuid,uuid,text,numeric,uuid)',
    'public.dokkan_create_product_with_initial_stock(uuid,uuid,text,text,text,jsonb)'
  ]
  LOOP
    IF to_regprocedure(v_signature) IS NULL THEN
      RAISE EXCEPTION
        'Required legacy function is missing: %',
        v_signature;
    END IF;
  END LOOP;
END;
$preflight$;

-- ------------------------------------------------------------
-- 1. Create product with one variant.
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dokkan_create_product(
  target_store_id uuid,
  product_name text,
  product_category text,
  product_brand text,
  variant_sku text,
  variant_barcode text,
  variant_size text,
  variant_color text,
  variant_price numeric,
  variant_cost numeric,
  p_pin_token_hash text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  PERFORM private.dokkan_require_store_section_pin_session(
    target_store_id,
    p_pin_token_hash
  );

  RETURN public.dokkan_create_product(
    target_store_id,
    product_name,
    product_category,
    product_brand,
    variant_sku,
    variant_barcode,
    variant_size,
    variant_color,
    variant_price,
    variant_cost
  );
END;
$function$;

-- ------------------------------------------------------------
-- 2. Create product with multiple variants.
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dokkan_create_product_with_variants(
  target_store_id uuid,
  product_name text,
  product_category text,
  product_brand text,
  variants jsonb,
  p_pin_token_hash text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  PERFORM private.dokkan_require_store_section_pin_session(
    target_store_id,
    p_pin_token_hash
  );

  RETURN public.dokkan_create_product_with_variants(
    target_store_id,
    product_name,
    product_category,
    product_brand,
    variants
  );
END;
$function$;

-- ------------------------------------------------------------
-- 3. Add product variant.
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dokkan_add_product_variant(
  target_store_id uuid,
  target_product_id uuid,
  variant_sku text,
  variant_barcode text,
  variant_size text,
  variant_color text,
  variant_price numeric,
  variant_cost numeric,
  p_pin_token_hash text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  PERFORM private.dokkan_require_store_section_pin_session(
    target_store_id,
    p_pin_token_hash
  );

  RETURN public.dokkan_add_product_variant(
    target_store_id,
    target_product_id,
    variant_sku,
    variant_barcode,
    variant_size,
    variant_color,
    variant_price,
    variant_cost
  );
END;
$function$;

-- ------------------------------------------------------------
-- 4. Update product variant.
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dokkan_update_product_variant(
  target_variant_id uuid,
  variant_sku text,
  variant_barcode text,
  variant_size text,
  variant_color text,
  variant_price numeric,
  variant_cost numeric,
  p_pin_token_hash text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_store_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  SELECT store_id
  INTO v_store_id
  FROM public.dokkan_product_variants
  WHERE id = target_variant_id;

  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'product variant not found';
  END IF;

  PERFORM private.dokkan_require_store_section_pin_session(
    v_store_id,
    p_pin_token_hash
  );

  PERFORM public.dokkan_update_product_variant(
    target_variant_id,
    variant_sku,
    variant_barcode,
    variant_size,
    variant_color,
    variant_price,
    variant_cost
  );
END;
$function$;

-- ------------------------------------------------------------
-- 5. Update product details.
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dokkan_update_product(
  target_product_id uuid,
  product_name text,
  product_category text,
  product_brand text,
  product_status text,
  p_pin_token_hash text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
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
  WHERE id = target_product_id;

  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'product not found';
  END IF;

  PERFORM private.dokkan_require_store_section_pin_session(
    v_store_id,
    p_pin_token_hash
  );

  PERFORM public.dokkan_update_product(
    target_product_id,
    product_name,
    product_category,
    product_brand,
    product_status
  );
END;
$function$;

-- ------------------------------------------------------------
-- 6. Record manual inventory movement.
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dokkan_record_inventory_movement(
  target_store_id uuid,
  target_branch_id uuid,
  target_variant_id uuid,
  movement text,
  movement_quantity numeric,
  target_reference_id uuid,
  p_pin_token_hash text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  PERFORM private.dokkan_require_store_section_pin_session(
    target_store_id,
    p_pin_token_hash
  );

  RETURN public.dokkan_record_inventory_movement(
    target_store_id,
    target_branch_id,
    target_variant_id,
    movement,
    movement_quantity,
    target_reference_id
  );
END;
$function$;

-- ------------------------------------------------------------
-- 7. Restrict legacy overloads.
-- ------------------------------------------------------------

REVOKE EXECUTE ON FUNCTION
  public.dokkan_create_product(
    uuid,text,text,text,text,text,text,text,numeric,numeric
  )
FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION
  public.dokkan_create_product_with_variants(
    uuid,text,text,text,jsonb
  )
FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION
  public.dokkan_add_product_variant(
    uuid,uuid,text,text,text,text,numeric,numeric
  )
FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION
  public.dokkan_update_product_variant(
    uuid,text,text,text,text,numeric,numeric
  )
FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION
  public.dokkan_update_product(
    uuid,text,text,text,text
  )
FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION
  public.dokkan_record_inventory_movement(
    uuid,uuid,uuid,text,numeric,uuid
  )
FROM PUBLIC, anon, authenticated;

-- The old six-argument initial-stock function has no PIN.
-- It must not be callable by application users.
REVOKE EXECUTE ON FUNCTION
  public.dokkan_create_product_with_initial_stock(
    uuid,uuid,text,text,text,jsonb
  )
FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- 8. Grant only the PIN-protected overloads to authenticated.
-- ------------------------------------------------------------

GRANT EXECUTE ON FUNCTION
  public.dokkan_create_product(
    uuid,text,text,text,text,text,text,text,numeric,numeric,text
  )
TO authenticated;

GRANT EXECUTE ON FUNCTION
  public.dokkan_create_product_with_variants(
    uuid,text,text,text,jsonb,text
  )
TO authenticated;

GRANT EXECUTE ON FUNCTION
  public.dokkan_add_product_variant(
    uuid,uuid,text,text,text,text,numeric,numeric,text
  )
TO authenticated;

GRANT EXECUTE ON FUNCTION
  public.dokkan_update_product_variant(
    uuid,text,text,text,text,numeric,numeric,text
  )
TO authenticated;

GRANT EXECUTE ON FUNCTION
  public.dokkan_update_product(
    uuid,text,text,text,text,text
  )
TO authenticated;

GRANT EXECUTE ON FUNCTION
  public.dokkan_record_inventory_movement(
    uuid,uuid,uuid,text,numeric,uuid,text
  )
TO authenticated;

-- The eight-argument initial-stock function already validates PIN.
GRANT EXECUTE ON FUNCTION
  public.dokkan_create_product_with_initial_stock(
    uuid,uuid,text,text,text,jsonb,uuid,text
  )
TO authenticated;

-- ------------------------------------------------------------
-- 9. Verify the resulting permissions.
-- ------------------------------------------------------------

DO $verify$
DECLARE
  v_old_signature text;
  v_new_signature text;
BEGIN
  FOR v_old_signature, v_new_signature IN
    SELECT *
    FROM (
      VALUES
        (
          'public.dokkan_create_product(uuid,text,text,text,text,text,text,text,numeric,numeric)',
          'public.dokkan_create_product(uuid,text,text,text,text,text,text,text,numeric,numeric,text)'
        ),
        (
          'public.dokkan_create_product_with_variants(uuid,text,text,text,jsonb)',
          'public.dokkan_create_product_with_variants(uuid,text,text,text,jsonb,text)'
        ),
        (
          'public.dokkan_add_product_variant(uuid,uuid,text,text,text,text,numeric,numeric)',
          'public.dokkan_add_product_variant(uuid,uuid,text,text,text,text,numeric,numeric,text)'
        ),
        (
          'public.dokkan_update_product_variant(uuid,text,text,text,text,numeric,numeric)',
          'public.dokkan_update_product_variant(uuid,text,text,text,text,numeric,numeric,text)'
        ),
        (
          'public.dokkan_update_product(uuid,text,text,text,text)',
          'public.dokkan_update_product(uuid,text,text,text,text,text)'
        ),
        (
          'public.dokkan_record_inventory_movement(uuid,uuid,uuid,text,numeric,uuid)',
          'public.dokkan_record_inventory_movement(uuid,uuid,uuid,text,numeric,uuid,text)'
        )
    ) AS signatures(old_signature, new_signature)
  LOOP
    IF has_function_privilege(
      'authenticated',
      to_regprocedure(v_old_signature),
      'EXECUTE'
    ) THEN
      RAISE EXCEPTION
        'Legacy function remains executable by authenticated: %',
        v_old_signature;
    END IF;

    IF NOT has_function_privilege(
      'authenticated',
      to_regprocedure(v_new_signature),
      'EXECUTE'
    ) THEN
      RAISE EXCEPTION
        'PIN-protected function is not executable by authenticated: %',
        v_new_signature;
    END IF;
  END LOOP;

  IF has_function_privilege(
    'authenticated',
    to_regprocedure(
      'public.dokkan_create_product_with_initial_stock(uuid,uuid,text,text,text,jsonb)'
    ),
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION
      'Legacy initial-stock overload is still executable';
  END IF;

  IF NOT has_function_privilege(
    'authenticated',
    to_regprocedure(
      'public.dokkan_create_product_with_initial_stock(uuid,uuid,text,text,text,jsonb,uuid,text)'
    ),
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION
      'PIN-protected initial-stock function is not executable';
  END IF;
END;
$verify$;

COMMIT;

-- Expected result: 7 PIN-protected functions are executable
-- by authenticated users, and their legacy counterparts are not.
