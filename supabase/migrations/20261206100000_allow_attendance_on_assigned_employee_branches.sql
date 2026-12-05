-- Dokkan: Allow monthly attendance on any assigned employee branch.
-- One attendance record per employee per calendar day.
-- Preserves existing attendance rows and history.
-- Apply to DOKKAN-ATTENDANCE-TEST only after review.

BEGIN;

-- 1) Safety checks before changing existing constraints.
DO $$
BEGIN
  IF to_regclass('public.dokkan_employees') IS NULL
     OR to_regclass('public.dokkan_employee_branches') IS NULL
     OR to_regclass('public.dokkan_employee_monthly_attendance') IS NULL
     OR to_regclass('public.dokkan_employee_monthly_attendance_history') IS NULL THEN
    RAISE EXCEPTION 'EXPECTED_EMPLOYEE_ATTENDANCE_SCHEMA_NOT_FOUND';
  END IF;

  IF to_regprocedure(
    'private.dokkan_log_monthly_attendance_history()'
  ) IS NULL THEN
    RAISE EXCEPTION 'ATTENDANCE_HISTORY_FUNCTION_NOT_FOUND';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.dokkan_employee_monthly_attendance a
    LEFT JOIN public.dokkan_employee_branches eb
      ON eb.employee_id = a.employee_id
     AND eb.store_id = a.store_id
     AND eb.branch_id = a.branch_id
    WHERE eb.employee_id IS NULL
  ) THEN
    RAISE EXCEPTION 'EXISTING_ATTENDANCE_BRANCH_NOT_ASSIGNED_TO_EMPLOYEE';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.dokkan_employee_monthly_attendance
    GROUP BY employee_id, work_date
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'DUPLICATE_EMPLOYEE_ATTENDANCE_DAY';
  END IF;
END;
$$;

-- 2) Keep one attendance row per employee per day.
-- This constraint already exists in the expected schema.
-- Verify it rather than creating a duplicate.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid =
      'public.dokkan_employee_monthly_attendance'::regclass
      AND conname = 'dokkan_monthly_attendance_employee_day_unique'
  ) THEN
    ALTER TABLE public.dokkan_employee_monthly_attendance
      ADD CONSTRAINT dokkan_monthly_attendance_employee_day_unique
      UNIQUE (employee_id, work_date);
  END IF;
END;
$$;

-- 3) Attendance is linked to the employee and selected branch
-- through application validation and RLS, not the employee's
-- primary branch_id column.
ALTER TABLE public.dokkan_employee_monthly_attendance
  DROP CONSTRAINT IF EXISTS dokkan_monthly_employee_branch_fk;

-- 4) Read policy:
-- A permitted store role may read attendance for an employee
-- in the selected branch, provided the caller can access that branch.
DROP POLICY IF EXISTS dokkan_monthly_attendance_read
ON public.dokkan_employee_monthly_attendance;

CREATE POLICY dokkan_monthly_attendance_read
ON public.dokkan_employee_monthly_attendance
FOR SELECT
TO authenticated
USING (
  private.dokkan_has_role(
    store_id,
    ARRAY['owner', 'admin', 'manager']::text[]
  )
  AND private.dokkan_can_branch(branch_id)
  AND EXISTS (
    SELECT 1
    FROM public.dokkan_employees e
    WHERE e.id = dokkan_employee_monthly_attendance.employee_id
      AND e.store_id = dokkan_employee_monthly_attendance.store_id
  )
);

-- 5) Insert policy:
-- The employee must be active and assigned to the selected branch.
DROP POLICY IF EXISTS dokkan_monthly_attendance_insert
ON public.dokkan_employee_monthly_attendance;

CREATE POLICY dokkan_monthly_attendance_insert
ON public.dokkan_employee_monthly_attendance
FOR INSERT
TO authenticated
WITH CHECK (
  private.dokkan_has_role(
    store_id,
    ARRAY['owner', 'admin', 'manager']::text[]
  )
  AND private.dokkan_can_branch(branch_id)
  AND created_by = (SELECT auth.uid())
  AND updated_by = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.dokkan_employees e
    JOIN public.dokkan_employee_branches eb
      ON eb.employee_id = e.id
     AND eb.store_id = e.store_id
     AND eb.branch_id = dokkan_employee_monthly_attendance.branch_id
    WHERE e.id = dokkan_employee_monthly_attendance.employee_id
      AND e.store_id = dokkan_employee_monthly_attendance.store_id
      AND e.status = 'active'
  )
);

-- 6) Update policy:
-- Existing attendance can be edited only by a role authorized
-- for its branch. The employee must remain in the same store.
DROP POLICY IF EXISTS dokkan_monthly_attendance_update
ON public.dokkan_employee_monthly_attendance;

CREATE POLICY dokkan_monthly_attendance_update
ON public.dokkan_employee_monthly_attendance
FOR UPDATE
TO authenticated
USING (
  private.dokkan_has_role(
    store_id,
    ARRAY['owner', 'admin', 'manager']::text[]
  )
  AND private.dokkan_can_branch(branch_id)
  AND EXISTS (
    SELECT 1
    FROM public.dokkan_employees e
    WHERE e.id = dokkan_employee_monthly_attendance.employee_id
      AND e.store_id = dokkan_employee_monthly_attendance.store_id
  )
)
WITH CHECK (
  private.dokkan_has_role(
    store_id,
    ARRAY['owner', 'admin', 'manager']::text[]
  )
  AND private.dokkan_can_branch(branch_id)
  AND updated_by = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.dokkan_employees e
    WHERE e.id = dokkan_employee_monthly_attendance.employee_id
      AND e.store_id = dokkan_employee_monthly_attendance.store_id
  )
);

-- 7) Keep the existing history table, history trigger,
-- history function and their permissions unchanged.

COMMIT;