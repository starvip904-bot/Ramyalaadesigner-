
-- Dokkan security hardening
-- Scope: public Dokkan tables only.
-- Existing RLS policies remain unchanged.
-- Existing function permissions remain unchanged.

BEGIN;

-- 1) Remove broad direct table privileges.
-- 2) Keep authenticated SELECT access; RLS still controls visible rows.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename LIKE 'dokkan\_%' ESCAPE '\'
  LOOP
    EXECUTE format(
      'REVOKE ALL PRIVILEGES ON TABLE public.%I FROM anon, authenticated',
      r.tablename
    );

    EXECUTE format(
      'GRANT SELECT ON TABLE public.%I TO authenticated',
      r.tablename
    );
  END LOOP;
END
$$;

-- 3) Preserve only the direct writes supported by
-- existing authenticated RLS policies.

GRANT INSERT, UPDATE
ON TABLE public.dokkan_employee_attendance
TO authenticated;

GRANT INSERT, UPDATE
ON TABLE public.dokkan_employee_attendance_breaks
TO authenticated;

GRANT INSERT, UPDATE
ON TABLE public.dokkan_employee_monthly_attendance
TO authenticated;

GRANT INSERT, UPDATE
ON TABLE public.dokkan_employee_weekly_shifts
TO authenticated;

GRANT INSERT, UPDATE
ON TABLE public.dokkan_inventory_alert_thresholds
TO authenticated;

-- 4) Secure future tables created by postgres in public.
-- New tables grant SELECT to authenticated, but no direct writes.
ALTER DEFAULT PRIVILEGES
FOR ROLE postgres
IN SCHEMA public
REVOKE ALL ON TABLES FROM anon, authenticated;

ALTER DEFAULT PRIVILEGES
FOR ROLE postgres
IN SCHEMA public
GRANT SELECT ON TABLES TO authenticated;

-- 5) Secure future functions created by postgres.
-- New RPCs must receive explicit EXECUTE grants in their migrations.
-- Existing function permissions are NOT changed by these statements.
ALTER DEFAULT PRIVILEGES
FOR ROLE postgres
IN SCHEMA public
REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;

COMMIT;
