-- Dokkan: enforce financial roles and assigned-branch scope in the expense RPC.
-- Review and validate in a non-production database before applying anywhere.

BEGIN;

DO $$
BEGIN
  IF to_regprocedure('private.dokkan_can_branch(uuid)') IS NULL THEN
    RAISE EXCEPTION
      'Preflight failed: private.dokkan_can_branch(uuid) does not exist';
  END IF;

  IF to_regprocedure('private.dokkan_has_role(uuid,text[])') IS NULL THEN
    RAISE EXCEPTION
      'Preflight failed: private.dokkan_has_role(uuid,text[]) does not exist';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.dokkan_record_expense(
  target_store_id uuid,
  target_branch_id uuid,
  expense_title text,
  expense_category text,
  expense_amount numeric,
  expense_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  new_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  IF target_store_id IS NULL
     OR target_branch_id IS NULL
     OR expense_title IS NULL
     OR length(trim(expense_title)) = 0
     OR expense_category IS NULL
     OR length(trim(expense_category)) = 0
     OR expense_amount IS NULL
     OR expense_amount <= 0
     OR expense_amount::text IN ('NaN', 'Infinity', '-Infinity')
     OR (expense_notes IS NOT NULL AND length(expense_notes) > 1000)
  THEN
    RAISE EXCEPTION 'invalid expense';
  END IF;

  IF NOT private.dokkan_has_role(
       target_store_id,
       ARRAY['owner', 'admin', 'manager']::text[]
     )
     OR NOT private.dokkan_can_branch(target_branch_id)
     OR NOT EXISTS (
       SELECT 1
       FROM public.dokkan_branches b
       WHERE b.id = target_branch_id
         AND b.store_id = target_store_id
         AND b.status = 'active'
     )
  THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  INSERT INTO public.dokkan_expenses (
    store_id,
    branch_id,
    title,
    category,
    amount,
    notes,
    created_by
  )
  VALUES (
    target_store_id,
    target_branch_id,
    trim(expense_title),
    trim(expense_category),
    expense_amount,
    NULLIF(trim(expense_notes), ''),
    auth.uid()
  )
  RETURNING id INTO new_id;

  RETURN new_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.dokkan_record_expense(
  uuid, uuid, text, text, numeric, text
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.dokkan_record_expense(
  uuid, uuid, text, text, numeric, text
) TO authenticated;

COMMIT;
