
BEGIN;

-- ============================================================
-- Dokkan: Owner-only subscription request access
-- Store owners can create, read, upload, submit and cancel drafts.
-- Platform owners retain access for review and approval.
-- Existing subscription records are preserved.
-- ============================================================


-- 1. Restrict reading subscription requests to store owners
-- and platform owners.

DROP POLICY IF EXISTS
  dokkan_subscription_requests_read_access
ON public.dokkan_subscription_requests;

CREATE POLICY dokkan_subscription_requests_read_access
ON public.dokkan_subscription_requests
FOR SELECT
TO authenticated
USING (
  private.dokkan_has_role(
    store_id,
    ARRAY['owner']::text[]
  )
  OR private.dokkan_is_platform_owner()
);


-- 2. Disable the legacy three-argument creation function.
-- The current application uses the four-argument monthly-only
-- function created by the later migration.

REVOKE ALL ON FUNCTION
  public.dokkan_create_subscription_request(
    text,
    text,
    numeric
  )
FROM PUBLIC, anon, authenticated;


-- 3. Replace draft cancellation with an owner-only function.

CREATE OR REPLACE FUNCTION
  public.dokkan_cancel_subscription_request(
    p_request_id uuid
  )
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_request public.dokkan_subscription_requests%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'not authenticated'
      USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_request
  FROM public.dokkan_subscription_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'subscription request not found';
  END IF;

  IF v_request.created_by IS DISTINCT FROM v_user_id
     OR v_request.status <> 'draft'
     OR NOT private.dokkan_has_role(
       v_request.store_id,
       ARRAY['owner']::text[]
     ) THEN
    RAISE EXCEPTION 'draft cannot be cancelled'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.dokkan_subscription_requests
  SET status = 'cancelled'
  WHERE id = p_request_id;

  INSERT INTO public.dokkan_audit_events (
    store_id,
    action,
    entity_type,
    entity_id,
    actor_id,
    metadata
  )
  VALUES (
    v_request.store_id,
    'cancel',
    'subscription_request',
    p_request_id,
    v_user_id,
    jsonb_build_object('status', 'cancelled')
  );
END;
$function$;


-- 4. Replace submission with an owner-only function.
-- The request must still be a draft and its exact proof file
-- must already exist in the private storage bucket.

CREATE OR REPLACE FUNCTION
  public.dokkan_submit_subscription_request(
    p_request_id uuid
  )
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_request public.dokkan_subscription_requests%ROWTYPE;
  v_file_size bigint;
  v_file_mime text;
  v_store_status text;
  v_subscription_status text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'not authenticated'
      USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_request
  FROM public.dokkan_subscription_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'subscription request not found';
  END IF;

  IF v_request.created_by IS DISTINCT FROM v_user_id
     OR v_request.status <> 'draft' THEN
    RAISE EXCEPTION 'request cannot be submitted';
  END IF;

  SELECT
    s.status,
    s.subscription_status
  INTO
    v_store_status,
    v_subscription_status
  FROM public.dokkan_stores AS s
  WHERE s.id = v_request.store_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'store not found';
  END IF;

  -- Only the active store owner may submit.
  -- Pending-payment stores are also supported for their owner.

  IF NOT EXISTS (
    SELECT 1
    FROM public.dokkan_members AS m
    WHERE m.store_id = v_request.store_id
      AND m.user_id = v_user_id
      AND m.status = 'active'
      AND m.role = 'owner'
      AND (
        v_store_status = 'active'
        OR (
          v_store_status = 'inactive'
          AND v_subscription_status = 'pending_payment'
        )
      )
  ) THEN
    RAISE EXCEPTION 'not authorized'
      USING ERRCODE = '42501';
  END IF;

  SELECT
    NULLIF(o.metadata ->> 'size', '')::bigint,
    o.metadata ->> 'mimetype'
  INTO
    v_file_size,
    v_file_mime
  FROM storage.objects AS o
  WHERE o.bucket_id = 'dokkan-subscription-proofs'
    AND o.name = v_request.proof_path;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'proof file not found';
  END IF;

  IF v_file_size IS NULL
     OR v_file_size < 1
     OR v_file_size > 5242880 THEN
    RAISE EXCEPTION 'invalid proof file size';
  END IF;

  IF v_file_mime IS DISTINCT FROM v_request.proof_mime_type THEN
    RAISE EXCEPTION 'proof file type mismatch';
  END IF;

  UPDATE public.dokkan_subscription_requests
  SET
    status = 'pending',
    proof_size = v_file_size,
    submitted_at = now()
  WHERE id = p_request_id;

  INSERT INTO public.dokkan_audit_events (
    store_id,
    action,
    entity_type,
    entity_id,
    actor_id,
    metadata
  )
  VALUES (
    v_request.store_id,
    'submit',
    'subscription_request',
    p_request_id,
    v_user_id,
    jsonb_build_object('status', 'pending')
  );
END;
$function$;


-- 5. Restrict execution of draft actions to authenticated users.
-- The functions themselves enforce the owner role.

REVOKE ALL ON FUNCTION
  public.dokkan_cancel_subscription_request(uuid)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.dokkan_cancel_subscription_request(uuid)
TO authenticated;

REVOKE ALL ON FUNCTION
  public.dokkan_submit_subscription_request(uuid)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.dokkan_submit_subscription_request(uuid)
TO authenticated;


-- 6. Restrict proof uploads to the store owner.
-- Existing pending-payment stores remain supported.

DROP POLICY IF EXISTS
  dokkan_subscription_proofs_upload
ON storage.objects;

CREATE POLICY dokkan_subscription_proofs_upload
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'dokkan-subscription-proofs'
  AND EXISTS (
    SELECT 1
    FROM public.dokkan_subscription_requests AS r
    JOIN public.dokkan_stores AS s
      ON s.id = r.store_id
    WHERE r.proof_path = name
      AND r.status = 'draft'
      AND r.created_by = (SELECT auth.uid())
      AND (
        s.status = 'active'
        OR (
          s.status = 'inactive'
          AND s.subscription_status = 'pending_payment'
        )
      )
      AND private.dokkan_has_role(
        r.store_id,
        ARRAY['owner']::text[]
      )
      AND (storage.foldername(name))[1] = r.store_id::text
      AND (storage.foldername(name))[2] = r.id::text
  )
);


-- 7. Restrict proof reading to store owners and platform owners.

DROP POLICY IF EXISTS
  dokkan_subscription_proofs_read
ON storage.objects;

CREATE POLICY dokkan_subscription_proofs_read
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'dokkan-subscription-proofs'
  AND EXISTS (
    SELECT 1
    FROM public.dokkan_subscription_requests AS r
    WHERE r.proof_path = name
      AND (
        private.dokkan_has_role(
          r.store_id,
          ARRAY['owner']::text[]
        )
        OR private.dokkan_is_platform_owner()
      )
  )
);


-- 8. Restrict deletion of cancelled draft proofs to their creator,
-- provided that the creator is still an active store owner.

DROP POLICY IF EXISTS
  dokkan_subscription_proofs_cancelled_draft_delete
ON storage.objects;

CREATE POLICY dokkan_subscription_proofs_cancelled_draft_delete
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'dokkan-subscription-proofs'
  AND EXISTS (
    SELECT 1
    FROM public.dokkan_subscription_requests AS r
    WHERE r.proof_path = name
      AND r.status = 'cancelled'
      AND r.created_by = (SELECT auth.uid())
      AND private.dokkan_has_role(
        r.store_id,
        ARRAY['owner']::text[]
      )
  )
);


COMMIT;
