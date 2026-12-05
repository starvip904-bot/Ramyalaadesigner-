BEGIN;

-- ============================================================
-- Dokkan: Fix subscription proof upload policy
-- Fix incorrect comparison between proof_path and store name.
-- Keep uploads restricted to the request owner and store owner.
-- ============================================================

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

    WHERE
      -- Match the exact uploaded object path.
      r.proof_path = name

      -- Only unfinished requests may receive a proof.
      AND r.status = 'draft'

      -- The authenticated user must have created this request.
      AND r.created_by = (SELECT auth.uid())

      -- Active stores are allowed.
      -- Inactive stores are allowed only while awaiting payment.
      AND (
        s.status = 'active'
        OR (
          s.status = 'inactive'
          AND s.subscription_status = 'pending_payment'
        )
      )

      -- Only the store owner may upload subscription proofs.
      AND private.dokkan_has_role(
        r.store_id,
        ARRAY['owner']::text[]
      )

      -- Enforce the expected storage folder structure:
      -- store_id / request_id / filename
      AND (storage.foldername(name))[1] = r.store_id::text
      AND (storage.foldername(name))[2] = r.id::text
  )
);

COMMIT;
