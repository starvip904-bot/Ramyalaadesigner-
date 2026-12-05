
-- Dokkan: Monthly employee attendance
-- Internal employee records only.
-- Save to integration branch. Do not apply to Supabase yet.

BEGIN;

-- Ensure the employee can be referenced with its exact store and branch.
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

-- Monthly attendance records.
CREATE TABLE IF NOT EXISTS public.dokkan_employee_monthly_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  store_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  work_date date NOT NULL,

  check_in_at timestamptz,
  check_out_at timestamptz,

  status text NOT NULL DEFAULT 'present'
    CHECK (status IN ('present', 'absent', 'leave', 'rest_day')),

  notes text,
  change_reason text NOT NULL,

  created_by uuid NOT NULL REFERENCES auth.users(id),
  updated_by uuid NOT NULL REFERENCES auth.users(id),

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT dokkan_monthly_employee_branch_fk
    FOREIGN KEY (employee_id, store_id, branch_id)
    REFERENCES public.dokkan_employees(id, store_id, branch_id),

  CONSTRAINT dokkan_monthly_branch_fk
    FOREIGN KEY (branch_id, store_id)
    REFERENCES public.dokkan_branches(id, store_id),

  CONSTRAINT dokkan_monthly_attendance_unique_day
    UNIQUE (employee_id, work_date),

  CONSTRAINT dokkan_monthly_attendance_id_store_branch_unique
    UNIQUE (id, store_id, branch_id),

  CONSTRAINT dokkan_monthly_attendance_time_check
    CHECK (
      (
        check_out_at IS NULL
        OR (
          check_in_at IS NOT NULL
          AND check_out_at >= check_in_at
        )
      )
      AND (
        status = 'present'
        OR (
          check_in_at IS NULL
          AND check_out_at IS NULL
        )
      )
    ),

  CONSTRAINT dokkan_monthly_attendance_reason_check
    CHECK (length(trim(change_reason)) >= 3),

  CONSTRAINT dokkan_monthly_attendance_notes_check
    CHECK (notes IS NULL OR length(notes) <= 1000)
);

CREATE INDEX IF NOT EXISTS dokkan_monthly_attendance_branch_date_idx
  ON public.dokkan_employee_monthly_attendance
  (store_id, branch_id, work_date);

CREATE INDEX IF NOT EXISTS dokkan_monthly_attendance_employee_date_idx
  ON public.dokkan_employee_monthly_attendance
  (store_id, employee_id, work_date DESC);

-- Immutable attendance change history.
CREATE TABLE IF NOT EXISTS public.dokkan_employee_monthly_attendance_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  store_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  attendance_id uuid NOT NULL,
  employee_id uuid NOT NULL,

  action_type text NOT NULL
    CHECK (action_type IN ('created', 'updated')),

  changed_by uuid NOT NULL REFERENCES auth.users(id),
  change_reason text NOT NULL,

  before_snapshot jsonb,
  after_snapshot jsonb NOT NULL,

  changed_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT dokkan_monthly_history_record_fk
    FOREIGN KEY (attendance_id, store_id, branch_id)
    REFERENCES public.dokkan_employee_monthly_attendance
      (id, store_id, branch_id),

  CONSTRAINT dokkan_monthly_history_reason_check
    CHECK (length(trim(change_reason)) >= 3)
);

CREATE INDEX IF NOT EXISTS dokkan_monthly_attendance_history_record_idx
  ON public.dokkan_employee_monthly_attendance_history
  (store_id, attendance_id, changed_at DESC);

-- Automatically record creation and every edit.
CREATE OR REPLACE FUNCTION private.dokkan_log_monthly_attendance_history()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id uuid;
BEGIN
  v_actor_id := auth.uid();

  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF NOT private.dokkan_has_role(
    NEW.store_id,
    ARRAY['owner', 'admin', 'manager']::text[]
  ) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED_FOR_STORE';
  END IF;

  IF NOT private.dokkan_can_branch(NEW.branch_id) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED_FOR_BRANCH';
  END IF;

  IF NEW.change_reason IS NULL
     OR length(trim(NEW.change_reason)) < 3 THEN
    RAISE EXCEPTION 'ATTENDANCE_CHANGE_REASON_REQUIRED';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.store_id IS DISTINCT FROM OLD.store_id
       OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
       OR NEW.employee_id IS DISTINCT FROM OLD.employee_id
       OR NEW.work_date IS DISTINCT FROM OLD.work_date THEN
      RAISE EXCEPTION 'ATTENDANCE_IDENTITY_FIELDS_CANNOT_CHANGE';
    END IF;
  END IF;

  INSERT INTO public.dokkan_employee_monthly_attendance_history (
    store_id,
    branch_id,
    attendance_id,
    employee_id,
    action_type,
    changed_by,
    change_reason,
    before_snapshot,
    after_snapshot
  )
  VALUES (
    NEW.store_id,
    NEW.branch_id,
    NEW.id,
    NEW.employee_id,
    CASE
      WHEN TG_OP = 'INSERT' THEN 'created'
      ELSE 'updated'
    END,
    v_actor_id,
    trim(NEW.change_reason),
    CASE
      WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD)
      ELSE NULL
    END,
    to_jsonb(NEW)
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS dokkan_monthly_attendance_history_trigger
ON public.dokkan_employee_monthly_attendance;

CREATE TRIGGER dokkan_monthly_attendance_history_trigger
AFTER INSERT OR UPDATE
ON public.dokkan_employee_monthly_attendance
FOR EACH ROW
EXECUTE FUNCTION private.dokkan_log_monthly_attendance_history();

-- Row-level security.
ALTER TABLE public.dokkan_employee_monthly_attendance
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.dokkan_employee_monthly_attendance_history
  ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS dokkan_monthly_attendance_manager_read
ON public.dokkan_employee_monthly_attendance;

CREATE POLICY dokkan_monthly_attendance_manager_read
ON public.dokkan_employee_monthly_attendance
FOR SELECT TO authenticated
USING (
  private.dokkan_has_role(
    store_id,
    ARRAY['owner', 'admin', 'manager']::text[]
  )
  AND private.dokkan_can_branch(branch_id)
);

DROP POLICY IF EXISTS dokkan_monthly_attendance_manager_insert
ON public.dokkan_employee_monthly_attendance;

CREATE POLICY dokkan_monthly_attendance_manager_insert
ON public.dokkan_employee_monthly_attendance
FOR INSERT TO authenticated
WITH CHECK (
  private.dokkan_has_role(
    store_id,
    ARRAY['owner', 'admin', 'manager']::text[]
  )
  AND private.dokkan_can_branch(branch_id)
  AND created_by = (SELECT auth.uid())
  AND updated_by = (SELECT auth.uid())
);

DROP POLICY IF EXISTS dokkan_monthly_attendance_manager_update
ON public.dokkan_employee_monthly_attendance;

CREATE POLICY dokkan_monthly_attendance_manager_update
ON public.dokkan_employee_monthly_attendance
FOR UPDATE TO authenticated
USING (
  private.dokkan_has_role(
    store_id,
    ARRAY['owner', 'admin', 'manager']::text[]
  )
  AND private.dokkan_can_branch(branch_id)
)
WITH CHECK (
  private.dokkan_has_role(
    store_id,
    ARRAY['owner', 'admin', 'manager']::text[]
  )
  AND private.dokkan_can_branch(branch_id)
  AND updated_by = (SELECT auth.uid())
);

DROP POLICY IF EXISTS dokkan_monthly_attendance_history_read
ON public.dokkan_employee_monthly_attendance_history;

CREATE POLICY dokkan_monthly_attendance_history_read
ON public.dokkan_employee_monthly_attendance_history
FOR SELECT TO authenticated
USING (
  private.dokkan_has_role(
    store_id,
    ARRAY['owner', 'admin', 'manager']::text[]
  )
  AND private.dokkan_can_branch(branch_id)
);

-- Explicit permissions.
REVOKE ALL ON public.dokkan_employee_monthly_attendance
FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE
ON public.dokkan_employee_monthly_attendance
TO authenticated;

REVOKE ALL ON public.dokkan_employee_monthly_attendance_history
FROM PUBLIC, anon, authenticated;

GRANT SELECT
ON public.dokkan_employee_monthly_attendance_history
TO authenticated;

REVOKE ALL ON FUNCTION private.dokkan_log_monthly_attendance_history()
FROM PUBLIC, anon, authenticated;

COMMIT;
