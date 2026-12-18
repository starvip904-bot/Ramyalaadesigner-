BEGIN;

DO $preflight$
BEGIN
  IF to_regprocedure('public.dokkan_create_store(text,text)') IS NULL THEN
    RAISE EXCEPTION 'Required function public.dokkan_create_store(text,text) is missing';
  END IF;
END;
$preflight$;

-- The app-level store creation action is disabled. Keep this legacy free-plan
-- onboarding RPC unavailable to untrusted clients while preserving server use.
ALTER FUNCTION public.dokkan_create_store(text, text)
  SET search_path = '';

REVOKE ALL ON FUNCTION public.dokkan_create_store(text, text)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.dokkan_create_store(text, text)
  TO service_role;

COMMENT ON FUNCTION public.dokkan_create_store(text, text)
  IS 'Legacy onboarding RPC restricted to service_role; authenticated clients must use an approved paid-plan provisioning flow.';

COMMIT;
