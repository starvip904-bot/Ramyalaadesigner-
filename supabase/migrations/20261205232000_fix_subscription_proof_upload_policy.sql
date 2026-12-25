
BEGIN;

-- ============================================================
-- Dokkan: Fix subscription proof upload policy
-- Match the exact Storage object path, not the store name.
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
  storage.objects.bucket_id = 'dokkan-subscription-proofs'

  AND EXISTS (
    SELECT 1
    FROM public.dokkan_subscription_requests AS r
    JOIN public.dokkan_stores AS s
      ON s.id = r.store_id

    WHERE
      r.proof_path = storage.objects.name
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

      AND (storage.foldername(storage.objects.name))[1] = r.store_id::text
      AND (storage.foldername(storage.objects.name))[2] = r.id::text
  )
);

COMMIT;
