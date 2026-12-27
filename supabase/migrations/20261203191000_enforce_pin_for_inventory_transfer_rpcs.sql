
-- ============================================================
-- Dokkan: Enforce Store PIN for Inventory Transfer RPCs
-- Target: integration/fix-to-main
-- Preparation only. Do not apply without separate approval.
-- ============================================================

BEGIN;

-- 1. Verify required functions and helper

DO $preflight$
DECLARE
  v_signature text;
BEGIN
  FOREACH v_signature IN ARRAY ARRAY[
    'public.dokkan_request_inventory_transfer(uuid,uuid,uuid,uuid,numeric,text,text)',
    'public.dokkan_receive_inventory_transfer(uuid)',
    'public.dokkan_cancel_inventory_transfer(uuid)',
    'private.dokkan_require_store_section_pin_session(uuid,text)'
  ]
  LOOP
    IF to_regprocedure(v_signature) IS NULL THEN
      RAISE EXCEPTION 'Required function is missing: %', v_signature;
    END IF;
  END LOOP;

  IF to_regclass('public.dokkan_inventory_transfers') IS NULL THEN
    RAISE EXCEPTION 'Inventory transfers table is missing';
  END IF;
END;
$preflight$;


-- 2. Request transfer with PIN

CREATE OR REPLACE FUNCTION public.dokkan_request_inventory_transfer(
  p_store_id uuid,
  p_source_branch_id uuid,
  p_destination_branch_id uuid,
  p_product_variant_id uuid,
  p_quantity numeric,
  p_note text,
  p_idempotency_key text,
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

  RETURN public.dokkan_request_inventory_transfer(
    p_store_id,
    p_source_branch_id,
    p_destination_branch_id,
    p_product_variant_id,
    p_quantity,
    p_note,
    p_idempotency_key
  );
END;
$function$;


-- 3. Receive transfer with PIN

CREATE OR REPLACE FUNCTION public.dokkan_receive_inventory_transfer(
  p_transfer_id uuid,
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
  SELECT t.store_id
  INTO v_store_id
  FROM public.dokkan_inventory_transfers t
  WHERE t.id = p_transfer_id;

  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'inventory transfer not found';
  END IF;

  PERFORM private.dokkan_require_store_section_pin_session(
    v_store_id,
    p_pin_token_hash
  );

  RETURN public.dokkan_receive_inventory_transfer(
    p_transfer_id
  );
END;
$function$;


-- 4. Cancel transfer with PIN

CREATE OR REPLACE FUNCTION public.dokkan_cancel_inventory_transfer(
  p_transfer_id uuid,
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
  SELECT t.store_id
  INTO v_store_id
  FROM public.dokkan_inventory_transfers t
  WHERE t.id = p_transfer_id;

  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'inventory transfer not found';
  END IF;

  PERFORM private.dokkan_require_store_section_pin_session(
    v_store_id,
    p_pin_token_hash
  );

  RETURN public.dokkan_cancel_inventory_transfer(
    p_transfer_id
  );
END;
$function$;


-- 5. Remove direct access to legacy functions

REVOKE ALL ON FUNCTION
  public.dokkan_request_inventory_transfer(
    uuid, uuid, uuid, uuid, numeric, text, text
  )
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  public.dokkan_receive_inventory_transfer(uuid)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  public.dokkan_cancel_inventory_transfer(uuid)
FROM PUBLIC, anon, authenticated;


-- 6. Remove default PUBLIC execution from protected functions

REVOKE ALL ON FUNCTION
  public.dokkan_request_inventory_transfer(
    uuid, uuid, uuid, uuid, numeric, text, text, text
  )
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  public.dokkan_receive_inventory_transfer(uuid, text)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  public.dokkan_cancel_inventory_transfer(uuid, text)
FROM PUBLIC, anon, authenticated;


-- 7. Grant access to protected functions only

GRANT EXECUTE ON FUNCTION
  public.dokkan_request_inventory_transfer(
    uuid, uuid, uuid, uuid, numeric, text, text, text
  )
TO authenticated;

GRANT EXECUTE ON FUNCTION
  public.dokkan_receive_inventory_transfer(uuid, text)
TO authenticated;

GRANT EXECUTE ON FUNCTION
  public.dokkan_cancel_inventory_transfer(uuid, text)
TO authenticated;


-- 8. Verify permissions

DO $verify$
BEGIN
  IF has_function_privilege(
    'authenticated',
    to_regprocedure(
      'public.dokkan_request_inventory_transfer(uuid,uuid,uuid,uuid,numeric,text,text)'
    ),
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Legacy request transfer function is still executable';
  END IF;

  IF has_function_privilege(
    'authenticated',
    to_regprocedure(
      'public.dokkan_receive_inventory_transfer(uuid)'
    ),
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Legacy receive transfer function is still executable';
  END IF;

  IF has_function_privilege(
    'authenticated',
    to_regprocedure(
      'public.dokkan_cancel_inventory_transfer(uuid)'
    ),
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Legacy cancel transfer function is still executable';
  END IF;

  IF NOT has_function_privilege(
    'authenticated',
    to_regprocedure(
      'public.dokkan_request_inventory_transfer(uuid,uuid,uuid,uuid,numeric,text,text,text)'
    ),
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Protected request transfer function is not executable';
  END IF;

  IF NOT has_function_privilege(
    'authenticated',
    to_regprocedure(
      'public.dokkan_receive_inventory_transfer(uuid,text)'
    ),
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Protected receive transfer function is not executable';
  END IF;

  IF NOT has_function_privilege(
    'authenticated',
    to_regprocedure(
      'public.dokkan_cancel_inventory_transfer(uuid,text)'
    ),
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Protected cancel transfer function is not executable';
  END IF;
END;
$verify$;

COMMIT;

-- Expected:
-- Three PIN-protected transfer RPCs are executable by authenticated.
-- Legacy transfer RPCs are not directly executable.
-- Public and anonymous execution is revoked.
