
-- Dokkan: Employee weekly shifts, multi-branch assignment,
-- and atomic weekly schedule saving.
--
-- Reconstructed from the verified production schema.
-- Do NOT execute this migration against production again:
-- version 20261215201641 is already applied there.

BEGIN;

-- 1. Weekly shifts table.
CREATE TABLE IF NOT EXISTS public.dokkan_employee_weekly_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  weekday smallint NOT NULL,
  shift_number smallint NOT NULL,
  starts_at time NOT NULL,
  ends_at time NOT NULL,
  grace_minutes integer NOT NULL DEFAULT 0,
  break_mode text NOT NULL DEFAULT 'none',
  fixed_break_minutes integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  change_reason text NOT NULL,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT dokkan_employee_weekly_shifts_weekday_check
    CHECK (weekday >= 0 AND weekday <= 6),

  CONSTRAINT dokkan_employee_weekly_shifts_shift_number_check
    CHECK (shift_number IN (1, 2)),

  CONSTRAINT dokkan_employee_weekly_shifts_grace_minutes_check
    CHECK (grace_minutes >= 0 AND grace_minutes <= 240),

  CONSTRAINT dokkan_employee_weekly_shifts_break_mode_check
    CHECK (break_mode IN ('none', 'fixed', 'variable')),

  CONSTRAINT dokkan_employee_weekly_shifts_fixed_break_minutes_check
    CHECK (fixed_break_minutes >= 0 AND fixed_break_minutes <= 600),

  CONSTRAINT dokkan_weekly_break_check
    CHECK (
      (break_mode = 'none' AND fixed_break_minutes = 0)
      OR (break_mode = 'fixed' AND fixed_break_minutes > 0)
      OR (break_mode = 'variable')
    ),

  CONSTRAINT dokkan_weekly_reason_check
    CHECK (length(trim(change_reason)) >= 3),

  CONSTRAINT dokkan_weekly_branch_fk
    FOREIGN KEY (branch_id, store_id)
    REFERENCES public.dokkan_branches(id, store_id),

  CONSTRAINT dokkan_weekly_employee_branch_fk
    FOREIGN KEY (employee_id, branch_id)
    REFERENCES public.dokkan_employee_branches(employee_id, branch_id),

  CONSTRAINT dokkan_weekly_shift_unique
    UNIQUE (employee_id, branch_id, weekday, shift_number)
);

-- 2. Indexes.
CREATE INDEX IF NOT EXISTS dokkan_weekly_shifts_employee_idx
  ON public.dokkan_employee_weekly_shifts
  (store_id, branch_id, employee_id, weekday);

-- 3. Row Level Security.
ALTER TABLE public.dokkan_employee_weekly_shifts
  ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS dokkan_weekly_shifts_read
  ON public.dokkan_employee_weekly_shifts;

CREATE POLICY dokkan_weekly_shifts_read
  ON public.dokkan_employee_weekly_shifts
  FOR SELECT
  TO authenticated
  USING (
    private.dokkan_has_role(
      store_id,
      ARRAY['owner', 'admin', 'manager']::text[]
    )
    AND private.dokkan_can_branch(branch_id)
  );

DROP POLICY IF EXISTS dokkan_weekly_shifts_insert
  ON public.dokkan_employee_weekly_shifts;

CREATE POLICY dokkan_weekly_shifts_insert
  ON public.dokkan_employee_weekly_shifts
  FOR INSERT
  TO authenticated
  WITH CHECK (
    private.dokkan_has_role(
      store_id,
      ARRAY['owner', 'admin', 'manager']::text[]
    )
    AND private.dokkan_can_branch(branch_id)
    AND created_by = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS dokkan_weekly_shifts_update
  ON public.dokkan_employee_weekly_shifts;

CREATE POLICY dokkan_weekly_shifts_update
  ON public.dokkan_employee_weekly_shifts
  FOR UPDATE
  TO authenticated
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
  );

-- 4. Atomic weekly schedule saving RPC.
CREATE OR REPLACE FUNCTION public.dokkan_save_employee_weekly_schedule(
  p_store_id uuid,
  p_employee_id uuid,
  p_branch_id uuid,
  p_shifts jsonb,
  p_change_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_reason text;
  v_count integer := 0;
  v_invalid_count integer := 0;
  v_distinct_count integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'authenticated user required'
      USING ERRCODE = '42501';
  END IF;

  IF NOT private.dokkan_has_role(
    p_store_id,
    ARRAY['owner', 'admin', 'manager']::text[]
  ) OR NOT private.dokkan_can_branch(p_branch_id) THEN
    RAISE EXCEPTION 'not authorized'
      USING ERRCODE = '42501';
  END IF;

  v_reason := nullif(btrim(coalesce(p_change_reason, '')), '');

  IF v_reason IS NULL
     OR length(v_reason) < 3
     OR length(v_reason) > 500 THEN
    RAISE EXCEPTION 'invalid schedule change reason';
  END IF;

  IF p_shifts IS NULL
     OR jsonb_typeof(p_shifts) <> 'array'
     OR jsonb_array_length(p_shifts) > 14 THEN
    RAISE EXCEPTION 'invalid weekly schedule payload';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.dokkan_branches b
    WHERE b.id = p_branch_id
      AND b.store_id = p_store_id
      AND b.status = 'active'
  ) THEN
    RAISE EXCEPTION 'branch is invalid or inactive';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.dokkan_employees e
    JOIN public.dokkan_employee_branches eb
      ON eb.employee_id = e.id
     AND eb.branch_id = p_branch_id
    WHERE e.id = p_employee_id
      AND e.store_id = p_store_id
      AND e.status = 'active'
  ) THEN
    RAISE EXCEPTION 'employee is not active or not assigned to branch';
  END IF;

  SELECT count(*)
  INTO v_count
  FROM jsonb_to_recordset(p_shifts) AS x(
    weekday integer,
    shift_number integer,
    starts_at text,
    ends_at text,
    grace_minutes integer,
    break_mode text,
    fixed_break_minutes integer,
    is_active boolean
  );

  IF v_count <> jsonb_array_length(p_shifts) THEN
    RAISE EXCEPTION 'invalid shift row';
  END IF;

  SELECT count(*)
  INTO v_invalid_count
  FROM jsonb_to_recordset(p_shifts) AS x(
    weekday integer,
    shift_number integer,
    starts_at text,
    ends_at text,
    grace_minutes integer,
    break_mode text,
    fixed_break_minutes integer,
    is_active boolean
  )
  WHERE x.weekday IS NULL
     OR x.weekday NOT BETWEEN 0 AND 6
     OR x.shift_number IS NULL
     OR x.shift_number NOT IN (1, 2)
     OR x.starts_at IS NULL
     OR x.ends_at IS NULL
     OR x.starts_at !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9])?$'
     OR x.ends_at !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9])?$'
     OR x.starts_at::time = x.ends_at::time
     OR x.grace_minutes IS NULL
     OR x.grace_minutes NOT BETWEEN 0 AND 240
     OR x.break_mode NOT IN ('none', 'fixed', 'variable')
     OR x.fixed_break_minutes IS NULL
     OR x.fixed_break_minutes NOT BETWEEN 0 AND 600
     OR x.is_active IS NULL
     OR (x.break_mode = 'none' AND x.fixed_break_minutes <> 0)
     OR (x.break_mode = 'fixed' AND x.fixed_break_minutes <= 0);

  IF v_invalid_count > 0 THEN
    RAISE EXCEPTION 'one or more shifts contain invalid values';
  END IF;

  SELECT count(DISTINCT (x.weekday, x.shift_number))
  INTO v_distinct_count
  FROM jsonb_to_recordset(p_shifts) AS x(
    weekday integer,
    shift_number integer,
    starts_at text,
    ends_at text,
    grace_minutes integer,
    break_mode text,
    fixed_break_minutes integer,
    is_active boolean
  );

  IF v_distinct_count <> v_count THEN
    RAISE EXCEPTION 'duplicate weekday and shift number';
  END IF;

  INSERT INTO public.dokkan_employee_weekly_shifts (
    store_id,
    branch_id,
    employee_id,
    weekday,
    shift_number,
    starts_at,
    ends_at,
    grace_minutes,
    break_mode,
    fixed_break_minutes,
    is_active,
    change_reason,
    created_by,
    updated_at
  )
  SELECT
    p_store_id,
    p_branch_id,
    p_employee_id,
    x.weekday,
    x.shift_number,
    x.starts_at::time,
    x.ends_at::time,
    x.grace_minutes,
    x.break_mode,
    x.fixed_break_minutes,
    x.is_active,
    v_reason,
    auth.uid(),
    now()
  FROM jsonb_to_recordset(p_shifts) AS x(
    weekday integer,
    shift_number integer,
    starts_at text,
    ends_at text,
    grace_minutes integer,
    break_mode text,
    fixed_break_minutes integer,
    is_active boolean
  )
  ON CONFLICT (employee_id, branch_id, weekday, shift_number)
  DO UPDATE SET
    starts_at = EXCLUDED.starts_at,
    ends_at = EXCLUDED.ends_at,
    grace_minutes = EXCLUDED.grace_minutes,
    break_mode = EXCLUDED.break_mode,
    fixed_break_minutes = EXCLUDED.fixed_break_minutes,
    is_active = EXCLUDED.is_active,
    change_reason = EXCLUDED.change_reason,
    updated_at = now();

  GET DIAGNOSTICS v_count = ROW_COUNT;

  RETURN jsonb_build_object('saved', v_count);
END;
$function$;

REVOKE ALL ON FUNCTION
  public.dokkan_save_employee_weekly_schedule(uuid, uuid, uuid, jsonb, text)
  FROM PUBLIC;

REVOKE ALL ON FUNCTION
  public.dokkan_save_employee_weekly_schedule(uuid, uuid, uuid, jsonb, text)
  FROM anon;

GRANT EXECUTE ON FUNCTION
  public.dokkan_save_employee_weekly_schedule(uuid, uuid, uuid, jsonb, text)
  TO authenticated;

GRANT EXECUTE ON FUNCTION
  public.dokkan_save_employee_weekly_schedule(uuid, uuid, uuid, jsonb, text)
  TO service_role;

COMMIT;
