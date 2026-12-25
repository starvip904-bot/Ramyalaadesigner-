
-- ============================================================
-- Dokkan: Enforce Store PIN for Inventory Alert Thresholds
-- Target: integration/fix-to-main
-- Preparation only. Do not apply without separate approval.
-- ============================================================

BEGIN;

-- 1. Preflight checks

DO $preflight$
BEGIN
  IF to_regclass('public.dokkan_inventory_alert_thresholds') IS NULL THEN
    RAISE EXCEPTION 'Inventory alert thresholds table is missing';
  END IF;

  IF to_regprocedure(
    'private.dokkan_require_store_section_pin_session(uuid,text)'
  ) IS NULL THEN
    RAISE EXCEPTION 'Store PIN validation function is missing';
  END IF;

  IF to_regprocedure(
    'private.dokkan_can_inventory_branch(uuid,uuid)'
  ) IS NULL THEN
    RAISE EXCEPTION 'Inventory branch authorization function is missing';
  END IF;

  IF to_regprocedure(
    'private.dokkan_has_role(uuid,text[])'
  ) IS NULL THEN
    RAISE EXCEPTION 'Store role authorization function is missing';
  END IF;
END;
$preflight$;


-- 2. Create PIN-protected save function

CREATE OR REPLACE FUNCTION public.dokkan_save_inventory_alert_threshold(
  p_store_id uuid,
  p_branch_id uuid,
  p_product_variant_id uuid,
  p_minimum_quantity integer,
  p_pin_token_hash text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_threshold_id uuid;
BEGIN
  -- Require an authenticated user.
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  -- Validate required values.
  IF p_store_id IS NULL
     OR p_branch_id IS NULL
     OR p_product_variant_id IS NULL
     OR p_minimum_quantity IS NULL
     OR p_minimum_quantity < 0
  THEN
    RAISE EXCEPTION 'invalid inventory threshold';
  END IF;

  -- Verify the store PIN session.
  PERFORM private.dokkan_require_store_section_pin_session(
    p_store_id,
    p_pin_token_hash
  );

  -- Only owner and admin may change alert thresholds.
  IF NOT private.dokkan_has_role(
    p_store_id,
    ARRAY['owner', 'admin']
  ) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  -- Verify branch access.
  IF NOT private.dokkan_can_inventory_branch(
    p_store_id,
    p_branch_id
  ) THEN
    RAISE EXCEPTION 'not authorized for branch';
  END IF;

  -- Verify that the store is active.
  IF NOT EXISTS (
    SELECT 1
    FROM public.dokkan_stores s
    WHERE s.id = p_store_id
      AND s.status = 'active'
  ) THEN
    RAISE EXCEPTION 'store is not active';
  END IF;

  -- Verify that the product variant belongs to this store.
  IF NOT EXISTS (
    SELECT 1
    FROM public.dokkan_product_variants v
    WHERE v.id = p_product_variant_id
      AND v.store_id = p_store_id
  ) THEN
    RAISE EXCEPTION 'invalid product variant';
  END IF;

  -- Insert or update the threshold.
  INSERT INTO public.dokkan_inventory_alert_thresholds (
    store_id,
    branch_id,
    product_variant_id,
    minimum_quantity
  )
  VALUES (
    p_store_id,
    p_branch_id,
    p_product_variant_id,
    p_minimum_quantity
  )
  ON CONFLICT (branch_id, product_variant_id)
  DO UPDATE SET
    store_id = EXCLUDED.store_id,
    minimum_quantity = EXCLUDED.minimum_quantity
  RETURNING id INTO v_threshold_id;

  RETURN v_threshold_id;
END;
$function$;


-- 3. Remove direct table write permissions.
-- Authenticated users retain read access only.

REVOKE INSERT, UPDATE, DELETE
ON TABLE public.dokkan_inventory_alert_thresholds
FROM PUBLIC, anon, authenticated;

GRANT SELECT
ON TABLE public.dokkan_inventory_alert_thresholds
TO authenticated;


-- 4. Restrict RPC execution.

REVOKE ALL ON FUNCTION
  public.dokkan_save_inventory_alert_threshold(
    uuid, uuid, uuid, integer, text
  )
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.dokkan_save_inventory_alert_threshold(
    uuid, uuid, uuid, integer, text
  )
TO authenticated;


-- 5. Verify permissions.

DO $verify$
BEGIN
  IF has_table_privilege(
    'authenticated',
    'public.dokkan_inventory_alert_thresholds',
    'INSERT'
  ) THEN
    RAISE EXCEPTION 'Authenticated users still have direct INSERT access';
  END IF;

  IF has_table_privilege(
    'authenticated',
    'public.dokkan_inventory_alert_thresholds',
    'UPDATE'
  ) THEN
    RAISE EXCEPTION 'Authenticated users still have direct UPDATE access';
  END IF;

  IF NOT has_table_privilege(
    'authenticated',
    'public.dokkan_inventory_alert_thresholds',
    'SELECT'
  ) THEN
    RAISE EXCEPTION 'Authenticated users cannot read thresholds';
  END IF;

  IF NOT has_function_privilege(
    'authenticated',
    to_regprocedure(
      'public.dokkan_save_inventory_alert_threshold(uuid,uuid,uuid,integer,text)'
    ),
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Protected threshold function is not executable';
  END IF;
END;
$verify$;

COMMIT;

-- Expected:
-- Authenticated users can read inventory thresholds.
-- Direct table writes are revoked.
-- Threshold changes require the protected PIN RPC.
