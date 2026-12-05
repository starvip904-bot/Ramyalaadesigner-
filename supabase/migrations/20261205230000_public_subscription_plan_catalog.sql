
BEGIN;

-- ============================================================
-- Dokkan: Safe public subscription plan catalog
-- Public visitors can read published plan information only.
-- No direct access to platform settings is granted.
-- ============================================================

CREATE OR REPLACE FUNCTION public.dokkan_get_public_subscription_plan_catalog()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_settings jsonb;
  v_plans jsonb;
  v_addons jsonb;
  v_plan_code text;
  v_addon_code text;
  v_plan jsonb;
  v_addon jsonb;
  v_public_plans jsonb := '{}'::jsonb;
  v_public_addons jsonb := '{}'::jsonb;
BEGIN
  SELECT settings
  INTO v_settings
  FROM public.dokkan_platform_plan_settings
  WHERE singleton = true;

  IF v_settings IS NULL THEN
    RAISE EXCEPTION 'platform plan settings not initialized';
  END IF;

  v_plans := v_settings -> 'plans';
  v_addons := v_settings -> 'addons';

  IF jsonb_typeof(v_plans) <> 'object'
     OR jsonb_typeof(v_addons) <> 'object' THEN
    RAISE EXCEPTION 'invalid platform plan settings';
  END IF;

  -- Publish only the four supported plan definitions.
  FOREACH v_plan_code IN ARRAY ARRAY[
    'free',
    'basic',
    'professional',
    'enterprise'
  ]
  LOOP
    v_plan := v_plans -> v_plan_code;

    IF v_plan IS NULL
       OR jsonb_typeof(v_plan) <> 'object' THEN
      RAISE EXCEPTION 'missing public plan: %', v_plan_code;
    END IF;

    IF jsonb_typeof(v_plan -> 'limits') <> 'object'
       OR jsonb_typeof(v_plan -> 'features') <> 'array' THEN
      RAISE EXCEPTION 'invalid public plan data: %', v_plan_code;
    END IF;

    v_public_plans := jsonb_set(
      v_public_plans,
      ARRAY[v_plan_code],
      jsonb_build_object(
        'code', v_plan -> 'code',
        'name', v_plan -> 'name',
        'billing', v_plan -> 'billing',
        'monthlyPriceEgp', v_plan -> 'monthlyPriceEgp',
        'limits', jsonb_build_object(
          'stores', v_plan -> 'limits' -> 'stores',
          'branches', v_plan -> 'limits' -> 'branches',
          'users', v_plan -> 'limits' -> 'users',
          'products', v_plan -> 'limits' -> 'products',
          'storageGb', v_plan -> 'limits' -> 'storageGb'
        ),
        'features', v_plan -> 'features'
      ),
      true
    );
  END LOOP;

  -- Publish only the approved add-ons.
  FOREACH v_addon_code IN ARRAY ARRAY[
    'extra_branch',
    'extra_user',
    'extra_storage_10gb'
  ]
  LOOP
    v_addon := v_addons -> v_addon_code;

    IF v_addon IS NULL
       OR jsonb_typeof(v_addon) <> 'object' THEN
      RAISE EXCEPTION 'missing public add-on: %', v_addon_code;
    END IF;

    v_public_addons := jsonb_set(
      v_public_addons,
      ARRAY[v_addon_code],
      jsonb_build_object(
        'code', v_addon -> 'code',
        'name', v_addon -> 'name',
        'priceEgp', v_addon -> 'priceEgp',
        'billing', v_addon -> 'billing'
      ),
      true
    );
  END LOOP;

  RETURN jsonb_build_object(
    'currency', v_settings -> 'currency',
    'currencyLabel', v_settings -> 'currencyLabel',
    'billingCycles', jsonb_build_object(
      'monthly', 'شهري'
    ),
    'annualDiscountPercent', NULL,
    'plans', v_public_plans,
    'addons', v_public_addons
  );
END;
$function$;

-- The RPC is public, but the underlying settings table is not.
REVOKE ALL ON FUNCTION
  public.dokkan_get_public_subscription_plan_catalog()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.dokkan_get_public_subscription_plan_catalog()
TO anon, authenticated;

COMMENT ON FUNCTION
  public.dokkan_get_public_subscription_plan_catalog()
IS
'Returns a safe, whitelisted public view of Dokkan subscription plans and add-ons. Does not expose platform settings or administrative data.';

COMMIT;
