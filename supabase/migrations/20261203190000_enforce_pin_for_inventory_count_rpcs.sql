-- ============================================================
-- Dokkan: Enforce Store PIN for Inventory Count RPCs
-- Target: integration/fix-to-main
--
-- Adds PIN-protected overloads for all inventory count
-- mutations and restricts direct access to legacy functions.
--
-- IMPORTANT:
-- Do not apply this migration to Supabase without approval.
-- Requires:
--   1. Inventory count migrations
--   2. Store section PIN sessions
--   3. private.dokkan_require_store_section_pin_session
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Preflight: verify required functions and tables
-- ------------------------------------------------------------

DO $preflight$
DECLARE
  v_signature text;
BEGIN
  FOREACH v_signature IN ARRAY ARRAY[
    'public.dokkan_create_inventory_count(uuid,uuid,text,text,text,uuid)',
    'public.dokkan_add_inventory_count_item(uuid,uuid)',
    'public.dokkan_start_inventory_count(uuid)',
    'public.dokkan_record_inventory_count_item(uuid,uuid,numeric)',
    'public.dokkan_submit_inventory_count_for_review(uuid)',
    'public.dokkan_approve_inventory_count(uuid)',
    'private.dokkan_require_store_section_pin_session(uuid,text)'
  ]
  LOOP
    IF to_regprocedure(v_signature) IS NULL THEN
      RAISE EXCEPTION
        'Required function is missing: %',
        v_signature;
    END IF;
  END LOOP;

  IF to_regclass('public.dokkan_inventory_counts') IS NULL THEN
    RAISE EXCEPTION
      'Required table public.dokkan_inventory_counts is missing';
  END IF;
END;
$preflight$;


-- ------------------------------------------------------------
-- 2. Create inventory count
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dokkan_create_inventory_count(
  p_store_id uuid,
  p_branch_id uuid,
  p_count_number text,
  p_count_type text,
  p_notes text,
  p_original_count_id uuid,
  p_pin_token_hash text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  PERFORM private.dokkan_require_store_section_pin_session(
    p_store_id,
    p_pin_token_hash
  );

  RETURN public.dokkan_create_inventory_count(
    p_store_id,
    p_branch_id,
    p_count_number,
    p_count_type,
    p_notes,
    p_original_count_id
  );
END;
$function$;


-- ------------------------------------------------------------
-- 3. Add product variant to inventory count
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dokkan_add_inventory_count_item(
  p_count_id uuid,
  p_product_variant_id uuid,
  p_pin_token_hash text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_store_id uuid;
BEGIN
  SELECT c.store_id
  INTO v_store_id
  FROM public.dokkan_inventory_counts c
  WHERE c.id = p_count_id;

  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'inventory count not found';
  END IF;

  PERFORM private.dokkan_require_store_section_pin_session(
    v_store_id,
    p_pin_token_hash
  );

  RETURN public.dokkan_add_inventory_count_item(
    p_count_id,
    p_product_variant_id
  );
END;
$function$;


-- ------------------------------------------------------------
-- 4. Start inventory count
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dokkan_start_inventory_count(
  p_count_id uuid,
  p_pin_token_hash text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_store_id uuid;
BEGIN
  SELECT c.store_id
  INTO v_store_id
  FROM public.dokkan_inventory_counts c
  WHERE c.id = p_count_id;

  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'inventory count not found';
  END IF;

  PERFORM private.dokkan_require_store_section_pin_session(
    v_store_id,
    p_pin_token_hash
  );

  PERFORM public.dokkan_start_inventory_count(
    p_count_id
  );
END;
$function$;


-- ------------------------------------------------------------
-- 5. Record actual counted quantity
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dokkan_record_inventory_count_item(
  p_count_id uuid,
  p_product_variant_id uuid,
  p_actual_quantity numeric,
  p_pin_token_hash text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_store_id uuid;
BEGIN
  SELECT c.store_id
  INTO v_store_id
  FROM public.dokkan_inventory_counts c
  WHERE c.id = p_count_id;

  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'inventory count not found';
  END IF;

  PERFORM private.dokkan_require_store_section_pin_session(
    v_store_id,
    p_pin_token_hash
  );

  RETURN public.dokkan_record_inventory_count_item(
    p_count_id,
    p_product_variant_id,
    p_actual_quantity
  );
END;
$function$;


-- ------------------------------------------------------------
-- 6. Submit inventory count for review
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dokkan_submit_inventory_count_for_review(
  p_count_id uuid,
  p_pin_token_hash text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_store_id uuid;
BEGIN
  SELECT c.store_id
  INTO v_store_id
  FROM public.dokkan_inventory_counts c
  WHERE c.id = p_count_id;

  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'inventory count not found';
  END IF;

  PERFORM private.dokkan_require_store_section_pin_session(
    v_store_id,
    p_pin_token_hash
  );

  PERFORM public.dokkan_submit_inventory_count_for_review(
    p_count_id
  );
END;
$function$;


-- ------------------------------------------------------------
-- 7. Approve inventory count
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dokkan_approve_inventory_count(
  p_count_id uuid,
  p_pin_token_hash text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_store_id uuid;
BEGIN
  SELECT c.store_id
  INTO v_store_id
  FROM public.dokkan_inventory_counts c
  WHERE c.id = p_count_id;

  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'inventory count not found';
  END IF;

  PERFORM private.dokkan_require_store_section_pin_session(
    v_store_id,
    p_pin_token_hash
  );

  PERFORM public.dokkan_approve_inventory_count(
    p_count_id
  );
END;
$function$;


-- ------------------------------------------------------------
-- 8. Restrict legacy functions
-- ------------------------------------------------------------

REVOKE ALL ON FUNCTION
  public.dokkan_create_inventory_count(
    uuid, uuid, text, text, text, uuid
  )
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  public.dokkan_add_inventory_count_item(
    uuid, uuid
  )
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  public.dokkan_start_inventory_count(
    uuid
  )
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  public.dokkan_record_inventory_count_item(
    uuid, uuid, numeric
  )
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  public.dokkan_submit_inventory_count_for_review(
    uuid
  )
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  public.dokkan_approve_inventory_count(
    uuid
  )
FROM PUBLIC, anon, authenticated;


-- ------------------------------------------------------------
-- 9. Grant access to PIN-protected functions only
-- ------------------------------------------------------------

GRANT EXECUTE ON FUNCTION
  public.dokkan_create_inventory_count(
    uuid, uuid, text, text, text, uuid, text
  )
TO authenticated;

GRANT EXECUTE ON FUNCTION
  public.dokkan_add_inventory_count_item(
    uuid, uuid, text
  )
TO authenticated;

GRANT EXECUTE ON FUNCTION
  public.dokkan_start_inventory_count(
    uuid, text
  )
TO authenticated;

GRANT EXECUTE ON FUNCTION
  public.dokkan_record_inventory_count_item(
    uuid, uuid, numeric, text
  )
TO authenticated;

GRANT EXECUTE ON FUNCTION
  public.dokkan_submit_inventory_count_for_review(
    uuid, text
  )
TO authenticated;

GRANT EXECUTE ON FUNCTION
  public.dokkan_approve_inventory_count(
    uuid, text
  )
TO authenticated;


-- ------------------------------------------------------------
-- 10. Verify permissions
-- ------------------------------------------------------------

DO $verify$
DECLARE
  v_old_signature text;
  v_new_signature text;
BEGIN
  FOR v_old_signature, v_new_signature IN
    SELECT *
    FROM (
      VALUES
        (
          'public.dokkan_create_inventory_count(uuid,uuid,text,text,text,uuid)',
          'public.dokkan_create_inventory_count(uuid,uuid,text,text,text,uuid,text)'
        ),
        (
          'public.dokkan_add_inventory_count_item(uuid,uuid)',
          'public.dokkan_add_inventory_count_item(uuid,uuid,text)'
        ),
        (
          'public.dokkan_start_inventory_count(uuid)',
          'public.dokkan_start_inventory_count(uuid,text)'
        ),
        (
          'public.dokkan_record_inventory_count_item(uuid,uuid,numeric)',
          'public.dokkan_record_inventory_count_item(uuid,uuid,numeric,text)'
        ),
        (
          'public.dokkan_submit_inventory_count_for_review(uuid)',
          'public.dokkan_submit_inventory_count_for_review(uuid,text)'
        ),
        (
          'public.dokkan_approve_inventory_count(uuid)',
          'public.dokkan_approve_inventory_count(uuid,text)'
        )
    ) AS signatures(old_signature, new_signature)
  LOOP

    IF has_function_privilege(
      'authenticated',
      to_regprocedure(v_old_signature),
      'EXECUTE'
    ) THEN
      RAISE EXCEPTION
        'Legacy inventory count function remains executable: %',
        v_old_signature;
    END IF;

    IF NOT has_function_privilege(
      'authenticated',
      to_regprocedure(v_new_signature),
      'EXECUTE'
    ) THEN
      RAISE EXCEPTION
        'PIN-protected inventory count function is not executable: %',
        v_new_signature;
    END IF;

  END LOOP;
END;
$verify$;

COMMIT;

-- Expected result:
-- Six PIN-protected inventory count functions are executable
-- by authenticated users.
-- Their legacy counterparts are not directly executable.