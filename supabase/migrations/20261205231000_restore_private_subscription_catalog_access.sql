
BEGIN;

-- Restore authenticated-only access to the merchant subscription catalog.
-- Preserve the existing response structure used by the subscription page.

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
BEGIN
  -- Require a signed-in user.
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'authenticated user required'
      USING ERRCODE = '42501';
  END IF;

  SELECT settings
  INTO v_settings
  FROM public.dokkan_platform_plan_settings
  WHERE singleton = true;

  IF v_settings IS NULL THEN
    RAISE EXCEPTION 'platform plan settings not initialized';
  END IF;

  v_plans := v_settings -> 'plans';

  v_plans := jsonb_set(
    v_plans,
    '{basic,annualPriceEgp}',
    'null'::jsonb,
    true
  );

  v_plans := jsonb_set(
    v_plans,
    '{professional,annualPriceEgp}',
    'null'::jsonb,
    true
  );

  RETURN jsonb_build_object(
    'currency',
    v_settings -> 'currency',

    'currencyLabel',
    v_settings -> 'currencyLabel',

    'billingCycles',
    '{"monthly":"شهري"}'::jsonb,

    'annualDiscountPercent',
    'null'::jsonb,

    'plans',
    v_plans,

    'addons',
    v_settings -> 'addons'
  );
END;
$function$;

-- Remove public and anonymous execution.
REVOKE ALL ON FUNCTION
  public.dokkan_get_public_subscription_plan_catalog()
FROM PUBLIC, anon;

-- Keep access for authenticated users.
GRANT EXECUTE ON FUNCTION
  public.dokkan_get_public_subscription_plan_catalog()
TO authenticated;

COMMENT ON FUNCTION
  public.dokkan_get_public_subscription_plan_catalog()
IS
'Authenticated-only merchant subscription catalog. Preserves the existing response structure and monthly-only billing rules.';

COMMIT;
