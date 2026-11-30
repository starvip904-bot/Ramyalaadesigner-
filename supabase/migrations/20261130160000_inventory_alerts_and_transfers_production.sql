
-- Dokkan: production-ready inventory alerts and branch transfers
-- Prepared against the existing DOKKAN-PRODUCTION schema.
-- Review-only preparation: do not run until separately approved.

-- =========================================================
-- 1. Inventory alert thresholds
-- =========================================================

CREATE UNIQUE INDEX IF NOT EXISTS dokkan_product_variants_id_store_uidx
ON public.dokkan_product_variants (id, store_id);

CREATE TABLE IF NOT EXISTS public.dokkan_inventory_alert_thresholds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  product_variant_id uuid NOT NULL,
  minimum_quantity integer NOT NULL DEFAULT 5,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT dokkan_inventory_alert_thresholds_minimum_quantity_check
    CHECK (minimum_quantity >= 0),

  CONSTRAINT dokkan_inventory_alert_thresholds_branch_store_fkey
    FOREIGN KEY (branch_id, store_id)
    REFERENCES public.dokkan_branches (id, store_id)
    ON DELETE CASCADE,

  CONSTRAINT dokkan_inventory_alert_thresholds_variant_store_fkey
    FOREIGN KEY (product_variant_id, store_id)
    REFERENCES public.dokkan_product_variants (id, store_id)
    ON DELETE CASCADE,

  CONSTRAINT dokkan_inventory_alert_thresholds_branch_variant_key
    UNIQUE (branch_id, product_variant_id)
);

CREATE INDEX IF NOT EXISTS dokkan_inventory_alert_thresholds_store_branch_idx
ON public.dokkan_inventory_alert_thresholds (store_id, branch_id);

ALTER TABLE public.dokkan_inventory_alert_thresholds
  ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS dokkan_inventory_alert_thresholds_branch_read
ON public.dokkan_inventory_alert_thresholds;

CREATE POLICY dokkan_inventory_alert_thresholds_branch_read
ON public.dokkan_inventory_alert_thresholds
FOR SELECT
TO authenticated
USING (
  private.dokkan_is_member(store_id)
  AND private.dokkan_can_branch(branch_id)
);

DROP POLICY IF EXISTS dokkan_inventory_alert_thresholds_owner_admin_insert
ON public.dokkan_inventory_alert_thresholds;

CREATE POLICY dokkan_inventory_alert_thresholds_owner_admin_insert
ON public.dokkan_inventory_alert_thresholds
FOR INSERT
TO authenticated
WITH CHECK (
  private.dokkan_has_role(store_id, ARRAY['owner', 'admin'])
  AND private.dokkan_can_branch(branch_id)
);

DROP POLICY IF EXISTS dokkan_inventory_alert_thresholds_owner_admin_update
ON public.dokkan_inventory_alert_thresholds;

CREATE POLICY dokkan_inventory_alert_thresholds_owner_admin_update
ON public.dokkan_inventory_alert_thresholds
FOR UPDATE
TO authenticated
USING (
  private.dokkan_has_role(store_id, ARRAY['owner', 'admin'])
  AND private.dokkan_can_branch(branch_id)
)
WITH CHECK (
  private.dokkan_has_role(store_id, ARRAY['owner', 'admin'])
  AND private.dokkan_can_branch(branch_id)
);

REVOKE ALL PRIVILEGES
ON TABLE public.dokkan_inventory_alert_thresholds
FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE
ON TABLE public.dokkan_inventory_alert_thresholds
TO authenticated;

GRANT ALL PRIVILEGES
ON TABLE public.dokkan_inventory_alert_thresholds
TO service_role;


-- =========================================================
-- 2. Extend the existing inventory transfers table
-- =========================================================

ALTER TABLE public.dokkan_inventory_transfers
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS request_fingerprint text,
  ADD COLUMN IF NOT EXISTS note text;

CREATE UNIQUE INDEX IF NOT EXISTS dokkan_inventory_transfers_store_idempotency_uidx
ON public.dokkan_inventory_transfers (store_id, idempotency_key)
WHERE idempotency_key IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.dokkan_inventory_transfers'::regclass
      AND conname = 'dokkan_inventory_transfers_note_length_check'
  ) THEN
    ALTER TABLE public.dokkan_inventory_transfers
      ADD CONSTRAINT dokkan_inventory_transfers_note_length_check
      CHECK (note IS NULL OR length(note) <= 1000);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.dokkan_inventory_transfers'::regclass
      AND conname = 'dokkan_inventory_transfers_idempotency_length_check'
  ) THEN
    ALTER TABLE public.dokkan_inventory_transfers
      ADD CONSTRAINT dokkan_inventory_transfers_idempotency_length_check
      CHECK (
        idempotency_key IS NULL
        OR (
          length(trim(idempotency_key)) >= 8
          AND length(trim(idempotency_key)) <= 120
        )
      );
  END IF;
END;
$$;

DROP POLICY IF EXISTS dokkan_transfers_member_read
ON public.dokkan_inventory_transfers;

CREATE POLICY dokkan_transfers_member_read
ON public.dokkan_inventory_transfers
FOR SELECT
TO authenticated
USING (
  private.dokkan_has_role(
    store_id,
    ARRAY['owner', 'admin', 'stock_manager']
  )
  OR (
    private.dokkan_has_role(store_id, ARRAY['manager'])
    AND (
      private.dokkan_can_branch(source_branch_id)
      OR private.dokkan_can_branch(destination_branch_id)
    )
  )
);

-- Transfers must be changed through the protected RPCs only.
REVOKE ALL PRIVILEGES
ON TABLE public.dokkan_inventory_transfers
FROM PUBLIC, anon, authenticated;

GRANT SELECT
ON TABLE public.dokkan_inventory_transfers
TO authenticated;

GRANT ALL PRIVILEGES
ON TABLE public.dokkan_inventory_transfers
TO service_role;

-- Anonymous users must not read inventory movement records.
REVOKE ALL PRIVILEGES
ON TABLE public.dokkan_inventory_movements
FROM anon;

GRANT SELECT
ON TABLE public.dokkan_inventory_movements
TO authenticated;


-- =========================================================
-- 3. Request an inventory transfer
-- =========================================================

CREATE OR REPLACE FUNCTION public.dokkan_request_inventory_transfer(
  p_store_id uuid,
  p_source_branch_id uuid,
  p_destination_branch_id uuid,
  p_product_variant_id uuid,
  p_quantity numeric,
  p_note text,
  p_idempotency_key text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_role text;
  v_transfer_id uuid;
  v_existing_fingerprint text;
  v_fingerprint text;
  v_current_stock numeric := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  IF p_store_id IS NULL
     OR p_source_branch_id IS NULL
     OR p_destination_branch_id IS NULL
     OR p_product_variant_id IS NULL
     OR p_source_branch_id = p_destination_branch_id
     OR p_quantity IS NULL
     OR p_quantity <= 0
     OR p_quantity > 1000000
     OR p_quantity IN (
       'NaN'::numeric,
       'Infinity'::numeric,
       '-Infinity'::numeric
     )
     OR p_idempotency_key IS NULL
     OR length(trim(p_idempotency_key)) < 8
     OR length(trim(p_idempotency_key)) > 120
     OR (p_note IS NOT NULL AND length(p_note) > 1000)
  THEN
    RAISE EXCEPTION 'invalid inventory transfer';
  END IF;

  SELECT m.role
  INTO v_role
  FROM public.dokkan_members m
  WHERE m.store_id = p_store_id
    AND m.user_id = v_user_id
    AND m.status = 'active';

  IF v_role IS NULL
     OR v_role NOT IN ('owner', 'admin', 'manager', 'stock_manager')
  THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  IF v_role = 'manager'
     AND (
       NOT private.dokkan_can_branch(p_source_branch_id)
       OR NOT private.dokkan_can_branch(p_destination_branch_id)
     )
  THEN
    RAISE EXCEPTION 'not authorized for both branches';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.dokkan_stores s
    WHERE s.id = p_store_id
      AND s.status = 'active'
  ) THEN
    RAISE EXCEPTION 'store is not active';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.dokkan_branches b
    WHERE b.id = p_source_branch_id
      AND b.store_id = p_store_id
      AND b.status = 'active'
  ) OR NOT EXISTS (
    SELECT 1
    FROM public.dokkan_branches b
    WHERE b.id = p_destination_branch_id
      AND b.store_id = p_store_id
      AND b.status = 'active'
  ) THEN
    RAISE EXCEPTION 'invalid transfer branches';
  END IF;

  v_fingerprint := md5(
    p_source_branch_id::text || ':' ||
    p_destination_branch_id::text || ':' ||
    p_product_variant_id::text || ':' ||
    p_quantity::text || ':' ||
    coalesce(trim(p_note), '')
  );

  PERFORM pg_advisory_xact_lock(
    hashtextextended(
      p_store_id::text || ':' || trim(p_idempotency_key),
      0
    )
  );

  SELECT t.id, t.request_fingerprint
  INTO v_transfer_id, v_existing_fingerprint
  FROM public.dokkan_inventory_transfers t
  WHERE t.store_id = p_store_id
    AND t.idempotency_key = trim(p_idempotency_key)
  FOR UPDATE;

  IF v_transfer_id IS NOT NULL THEN
    IF v_existing_fingerprint IS DISTINCT FROM v_fingerprint THEN
      RAISE EXCEPTION
        'idempotency key reused with different transfer data';
    END IF;

    RETURN v_transfer_id;
  END IF;

  PERFORM 1
  FROM public.dokkan_product_variants v
  WHERE v.id = p_product_variant_id
    AND v.store_id = p_store_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid product variant';
  END IF;

  SELECT coalesce(sum(
    CASE m.movement_type
      WHEN 'opening' THEN m.quantity
      WHEN 'purchase' THEN m.quantity
      WHEN 'return' THEN m.quantity
      WHEN 'transfer_in' THEN m.quantity
      WHEN 'sale' THEN -m.quantity
      WHEN 'transfer_out' THEN -m.quantity
      WHEN 'damage' THEN -m.quantity
      WHEN 'adjustment' THEN m.quantity
      ELSE 0
    END
  ), 0)
  INTO v_current_stock
  FROM public.dokkan_inventory_movements m
  WHERE m.store_id = p_store_id
    AND m.branch_id = p_source_branch_id
    AND m.product_variant_id = p_product_variant_id;

  IF v_current_stock < p_quantity THEN
    RAISE EXCEPTION 'insufficient stock';
  END IF;

  INSERT INTO public.dokkan_inventory_transfers (
    store_id,
    source_branch_id,
    destination_branch_id,
    product_variant_id,
    quantity,
    status,
    requested_by,
    idempotency_key,
    request_fingerprint,
    note
  )
  VALUES (
    p_store_id,
    p_source_branch_id,
    p_destination_branch_id,
    p_product_variant_id,
    p_quantity,
    'requested',
    v_user_id,
    trim(p_idempotency_key),
    v_fingerprint,
    nullif(trim(p_note), '')
  )
  RETURNING id INTO v_transfer_id;

  INSERT INTO public.dokkan_audit_events (
    store_id,
    branch_id,
    actor_id,
    action,
    entity_type,
    entity_id,
    metadata
  )
  VALUES (
    p_store_id,
    p_source_branch_id,
    v_user_id,
    'inventory_transfer_requested',
    'inventory_transfer',
    v_transfer_id,
    jsonb_build_object(
      'source_branch_id', p_source_branch_id,
      'destination_branch_id', p_destination_branch_id,
      'product_variant_id', p_product_variant_id,
      'quantity', p_quantity
    )
  );

  RETURN v_transfer_id;
END;
$function$;


-- =========================================================
-- 4. Receive an inventory transfer
-- =========================================================

CREATE OR REPLACE FUNCTION public.dokkan_receive_inventory_transfer(
  p_transfer_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_transfer public.dokkan_inventory_transfers%ROWTYPE;
  v_role text;
  v_current_stock numeric := 0;
  v_out_movement_id uuid;
  v_in_movement_id uuid;
BEGIN
  IF v_user_id IS NULL OR p_transfer_id IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  SELECT *
  INTO v_transfer
  FROM public.dokkan_inventory_transfers t
  WHERE t.id = p_transfer_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'inventory transfer not found';
  END IF;

  SELECT m.role
  INTO v_role
  FROM public.dokkan_members m
  WHERE m.store_id = v_transfer.store_id
    AND m.user_id = v_user_id
    AND m.status = 'active';

  IF v_role IS NULL
     OR v_role NOT IN ('owner', 'admin', 'manager', 'stock_manager')
     OR (
       v_role = 'manager'
       AND (
         NOT private.dokkan_can_branch(v_transfer.source_branch_id)
         OR NOT private.dokkan_can_branch(v_transfer.destination_branch_id)
       )
     )
  THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  IF v_transfer.status = 'received' THEN
    RETURN v_transfer.id;
  END IF;

  IF v_transfer.status <> 'requested' THEN
    RAISE EXCEPTION 'transfer is not awaiting receipt';
  END IF;

  PERFORM 1
  FROM public.dokkan_product_variants v
  WHERE v.id = v_transfer.product_variant_id
    AND v.store_id = v_transfer.store_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid product variant';
  END IF;

  SELECT coalesce(sum(
    CASE m.movement_type
      WHEN 'opening' THEN m.quantity
      WHEN 'purchase' THEN m.quantity
      WHEN 'return' THEN m.quantity
      WHEN 'transfer_in' THEN m.quantity
      WHEN 'sale' THEN -m.quantity
      WHEN 'transfer_out' THEN -m.quantity
      WHEN 'damage' THEN -m.quantity
      WHEN 'adjustment' THEN m.quantity
      ELSE 0
    END
  ), 0)
  INTO v_current_stock
  FROM public.dokkan_inventory_movements m
  WHERE m.store_id = v_transfer.store_id
    AND m.branch_id = v_transfer.source_branch_id
    AND m.product_variant_id = v_transfer.product_variant_id;

  IF v_current_stock < v_transfer.quantity THEN
    RAISE EXCEPTION 'insufficient stock at receipt time';
  END IF;

  INSERT INTO public.dokkan_inventory_movements (
    store_id,
    branch_id,
    product_variant_id,
    movement_type,
    quantity,
    reference_id,
    note,
    created_by
  )
  VALUES (
    v_transfer.store_id,
    v_transfer.source_branch_id,
    v_transfer.product_variant_id,
    'transfer_out',
    v_transfer.quantity,
    v_transfer.id,
    'Inventory transfer out',
    v_user_id
  )
  RETURNING id INTO v_out_movement_id;

  INSERT INTO public.dokkan_inventory_movements (
    store_id,
    branch_id,
    product_variant_id,
    movement_type,
    quantity,
    reference_id,
    note,
    created_by
  )
  VALUES (
    v_transfer.store_id,
    v_transfer.destination_branch_id,
    v_transfer.product_variant_id,
    'transfer_in',
    v_transfer.quantity,
    v_transfer.id,
    'Inventory transfer in',
    v_user_id
  )
  RETURNING id INTO v_in_movement_id;

  UPDATE public.dokkan_inventory_transfers
  SET
    status = 'received',
    received_by = v_user_id,
    received_at = clock_timestamp()
  WHERE id = v_transfer.id
    AND status = 'requested';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'transfer receipt update failed';
  END IF;

  INSERT INTO public.dokkan_audit_events (
    store_id,
    branch_id,
    actor_id,
    action,
    entity_type,
    entity_id,
    metadata
  )
  VALUES (
    v_transfer.store_id,
    v_transfer.destination_branch_id,
    v_user_id,
    'inventory_transfer_received',
    'inventory_transfer',
    v_transfer.id,
    jsonb_build_object(
      'source_branch_id', v_transfer.source_branch_id,
      'destination_branch_id', v_transfer.destination_branch_id,
      'product_variant_id', v_transfer.product_variant_id,
      'quantity', v_transfer.quantity,
      'transfer_out_movement_id', v_out_movement_id,
      'transfer_in_movement_id', v_in_movement_id
    )
  );

  RETURN v_transfer.id;
END;
$function$;


-- =========================================================
-- 5. Cancel a pending inventory transfer
-- =========================================================

CREATE OR REPLACE FUNCTION public.dokkan_cancel_inventory_transfer(
  p_transfer_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_transfer public.dokkan_inventory_transfers%ROWTYPE;
  v_role text;
BEGIN
  IF v_user_id IS NULL OR p_transfer_id IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  SELECT *
  INTO v_transfer
  FROM public.dokkan_inventory_transfers t
  WHERE t.id = p_transfer_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'inventory transfer not found';
  END IF;

  SELECT m.role
  INTO v_role
  FROM public.dokkan_members m
  WHERE m.store_id = v_transfer.store_id
    AND m.user_id = v_user_id
    AND m.status = 'active';

  IF v_role IS NULL
     OR v_role NOT IN ('owner', 'admin', 'manager', 'stock_manager')
     OR (
       v_role = 'manager'
       AND (
         NOT private.dokkan_can_branch(v_transfer.source_branch_id)
         OR NOT private.dokkan_can_branch(v_transfer.destination_branch_id)
       )
     )
  THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  IF v_transfer.status = 'cancelled' THEN
    RETURN v_transfer.id;
  END IF;

  IF v_transfer.status <> 'requested' THEN
    RAISE EXCEPTION 'only pending transfers can be cancelled';
  END IF;

  UPDATE public.dokkan_inventory_transfers
  SET status = 'cancelled'
  WHERE id = v_transfer.id
    AND status = 'requested';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'transfer cancellation failed';
  END IF;

  INSERT INTO public.dokkan_audit_events (
    store_id,
    branch_id,
    actor_id,
    action,
    entity_type,
    entity_id,
    metadata
  )
  VALUES (
    v_transfer.store_id,
    v_transfer.source_branch_id,
    v_user_id,
    'inventory_transfer_cancelled',
    'inventory_transfer',
    v_transfer.id,
    jsonb_build_object(
      'source_branch_id', v_transfer.source_branch_id,
      'destination_branch_id', v_transfer.destination_branch_id,
      'product_variant_id', v_transfer.product_variant_id,
      'quantity', v_transfer.quantity
    )
  );

  RETURN v_transfer.id;
END;
$function$;


-- =========================================================
-- 6. Restrict RPC execution
-- =========================================================

REVOKE ALL ON FUNCTION public.dokkan_request_inventory_transfer(
  uuid, uuid, uuid, uuid, numeric, text, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.dokkan_request_inventory_transfer(
  uuid, uuid, uuid, uuid, numeric, text, text
) TO authenticated;

REVOKE ALL ON FUNCTION public.dokkan_receive_inventory_transfer(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.dokkan_receive_inventory_transfer(uuid)
TO authenticated;

REVOKE ALL ON FUNCTION public.dokkan_cancel_inventory_transfer(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.dokkan_cancel_inventory_transfer(uuid)
TO authenticated;
