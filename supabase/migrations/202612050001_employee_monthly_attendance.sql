
-- Dokkan: Safe monthly attendance compatibility migration
-- Target: DOKKAN-ATTENDANCE-TEST only
-- Preserves existing attendance records, history, trigger and legacy tables.
-- Aligns attendance security with one branch per employee.

BEGIN;

-- 1. Verify the expected existing schema before changing anything.
DO $$
BEGIN
  IF to_regclass('public.dokkan_employees') IS NULL
     OR to_regclass('public.dokkan_employee_monthly_attendance') IS NULL
     OR to_regclass('public.dokkan_employee_monthly_attendance_history') IS NULL
     OR to_regclass('public.dokkan_employee_branches') IS NULL THEN
    RAISE EXCEPTION 'EXPECTED_ATTENDANCE_SCHEMA_NOT_FOUND';
  END IF;

  IF to_regprocedure(
    'private.dokkan_log_monthly_attendance_history()'
  ) IS NULL THEN
    RAISE EXCEPTION 'EXISTING_ATTENDANCE_HISTORY_FUNCTION_NOT_FOUND';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'dokkan_employee_monthly_attendance'
      AND t.tgname = 'dokkan_monthly_attendance_history_trigger'
      AND NOT t.tgisinternal
  ) THEN
    RAISE EXCEPTION 'EXISTING_ATTENDANCE_HISTORY_TRIGGER_NOT_FOUND';
  END IF;
END;
$$;

-- 2. Refuse to continue if existing records violate one-branch rules.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.dokkan_employee_monthly_attendance a
    JOIN public.dokkan_employees e
      ON e.id = a.employee_id
     AND e.store_id = a.store_id
    WHERE e.branch_id IS DISTINCT FROM a.branch_id
  ) THEN
    RAISE EXCEPTION 'ATTENDANCE_EMPLOYEE_BRANCH_MISMATCH';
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

-- 3. Ensure employees have the composite key needed by attendance.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.dokkan_employees'::regclass
      AND conname = 'dokkan_employees_id_store_branch_unique'
  ) THEN
    ALTER TABLE public.dokkan_employees
      ADD CONSTRAINT dokkan_employees_id_store_branch_unique
      UNIQUE (id, store_id, branch_id);
  END IF;
END;
$$;

-- 4. Enforce that each attendance record belongs to the employee's
-- actual store and single assigned branch.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid =
      'public.dokkan_employee_monthly_attendance'::regclass
      AND conname = 'dokkan_monthly_employee_branch_fk'
  ) THEN
    ALTER TABLE public.dokkan_employee_monthly_attendance
      ADD CONSTRAINT dokkan_monthly_employee_branch_fk
      FOREIGN KEY (employee_id, store_id, branch_id)
      REFERENCES public.dokkan_employees (id, store_id, branch_id)
      NOT VALID;
  END IF;
END;
$$;

ALTER TABLE public.dokkan_employee_monthly_attendance
  VALIDATE CONSTRAINT dokkan_monthly_employee_branch_fk;

-- 5. Enforce one attendance record per employee per calendar day,
-- regardless of branch.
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

-- 6. Replace the three existing attendance policies by name.
-- This avoids adding permissive policies alongside the old ones.
-- Access remains limited to authorized store roles and branches.
-- Employee branch ownership is checked directly on dokkan_employees.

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
      AND e.branch_id = dokkan_employee_monthly_attendance.branch_id
  )
);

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
    WHERE e.id = dokkan_employee_monthly_attendance.employee_id
      AND e.store_id = dokkan_employee_monthly_attendance.store_id
      AND e.branch_id = dokkan_employee_monthly_attendance.branch_id
      AND e.status = 'active'
  )
);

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
      AND e.branch_id = dokkan_employee_monthly_attendance.branch_id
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
      AND e.branch_id = dokkan_employee_monthly_attendance.branch_id
  )
);

-- 7. Keep the existing history table, history policy, function,
-- trigger and permissions unchanged.

COMMIT;
