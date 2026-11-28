
-- ============================================================
-- Dokkan Security Hardening
-- Restrict public execution of SECURITY DEFINER functions.
--
-- Target: DOKKAN-ATTENDANCE-TEST only
-- Preserve explicit authenticated and service_role grants.
-- Keep the public subscription plan catalog accessible to anon.
-- ============================================================

BEGIN;

-- Remove default PUBLIC execution from future functions
-- created by the postgres migration role in public schema.
ALTER DEFAULT PRIVILEGES
  FOR ROLE postgres
  IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

DO $security_hardening$
DECLARE
  v_function record;
  v_public_catalog regprocedure :=
    to_regprocedure(
      'public.dokkan_get_public_subscription_plan_catalog()'
    );
BEGIN
  IF v_public_catalog IS NULL THEN
    RAISE EXCEPTION
      'Public subscription plan catalog function was not found';
  END IF;

  -- Restrict every SECURITY DEFINER function in public schema.
  FOR v_function IN
    SELECT
      p.oid,
      p.oid::regprocedure AS signature
    FROM pg_proc p
    JOIN pg_namespace n
      ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef = true
  LOOP

    -- Remove execution inherited by everyone.
    EXECUTE format(
      'REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC',
      v_function.signature
    );

    IF v_function.oid = v_public_catalog THEN

      -- This is the only SECURITY DEFINER function
      -- intentionally accessible to anonymous visitors.
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION %s TO anon',
        v_function.signature
      );

    ELSE

      -- No anonymous access to other SECURITY DEFINER functions.
      EXECUTE format(
        'REVOKE EXECUTE ON FUNCTION %s FROM anon',
        v_function.signature
      );

    END IF;

  END LOOP;

  -- Verify that no other SECURITY DEFINER function
  -- remains executable by PUBLIC or anon.
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n
      ON n.oid = p.pronamespace
    CROSS JOIN LATERAL aclexplode(
      COALESCE(
        p.proacl,
        acldefault('f', p.proowner)
      )
    ) a
    WHERE n.nspname = 'public'
      AND p.prosecdef = true
      AND a.privilege_type = 'EXECUTE'
      AND (
        a.grantee = 0
        OR (
          a.grantee = (
            SELECT oid
            FROM pg_roles
            WHERE rolname = 'anon'
          )
          AND p.oid <> v_public_catalog
        )
      )
  ) THEN
    RAISE EXCEPTION
      'Security verification failed: unexpected PUBLIC or anon execution grant remains';
  END IF;

  -- Verify that the public plan catalog remains accessible.
  IF NOT has_function_privilege(
    'anon',
    v_public_catalog,
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION
      'Public subscription plan catalog lost anonymous access';
  END IF;

END;
$security_hardening$;

COMMIT;

-- ============================================================
-- Post-migration verification
-- ============================================================

SELECT
  count(*) AS security_definer_functions,
  count(*) FILTER (
    WHERE has_function_privilege(
      'anon',
      p.oid,
      'EXECUTE'
    )
  ) AS functions_executable_by_anon,
  count(*) FILTER (
    WHERE has_function_privilege(
      'authenticated',
      p.oid,
      'EXECUTE'
    )
  ) AS functions_executable_by_authenticated
FROM pg_proc p
JOIN pg_namespace n
  ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prosecdef = true;

-- Expected:
-- security_definer_functions = 68
-- functions_executable_by_anon = 1
-- The remaining anonymous function is the public plan catalog.
