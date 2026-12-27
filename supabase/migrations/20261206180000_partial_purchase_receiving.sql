
BEGIN;

-- ============================================================
-- DOKKAN: PARTIAL PURCHASE RECEIVING
-- TEST FIRST
--
-- Features:
-- 1. Receive selected quantities per purchase item.
-- 2. Add only received quantities to inventory.
-- 3. Add only the received value to supplier balance.
-- 4. Support safe idempotent retries.
-- 5. Preserve store, role and branch authorization.
-- 6. Keep an audit trail for every receipt.
-- ============================================================


-- ------------------------------------------------------------
-- 1. RECEIPT RECORDS
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.dokkan_purchase_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  store_id uuid NOT NULL
    REFERENCES public.dokkan_stores(id)
    ON DELETE CASCADE,

  branch_id uuid NOT NULL
    REFERENCES public.dokkan_branches(id),

  purchase_id uuid NOT NULL
    REFERENCES public.dokkan_purchases(id),

  idempotency_key text NOT NULL,

  payload jsonb NOT NULL,

  created_by uuid
    REFERENCES auth.users(id)
    ON DELETE SET NULL,

  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT dokkan_purchase_receipts_key_valid
    CHECK (
      length(trim(idempotency_key)) BETWEEN 1 AND 160
    ),

  CONSTRAINT dokkan_purchase_receipts_payload_valid
    CHECK (
      jsonb_typeof(payload) = 'array'
      AND jsonb_array_length(payload) > 0
    ),

  CONSTRAINT dokkan_purchase_receipts_store_key_unique
    UNIQUE (store_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS
  dokkan_purchase_receipts_purchase_idx
ON public.dokkan_purchase_receipts (
  purchase_id,
  created_at DESC
);

ALTER TABLE public.dokkan_purchase_receipts
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.dokkan_purchase_receipts
  FROM PUBLIC, anon, authenticated;


-- ------------------------------------------------------------
-- 2. PARTIAL RECEIVING RPC
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dokkan_receive_purchase_partial(
  p_purchase_id uuid,
  p_items jsonb,
  p_idempotency_key text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$

DECLARE
  purchase_row public.dokkan_purchases%ROWTYPE;

  v_receipt_id uuid;
  v_existing_purchase_id uuid;
  v_existing_payload jsonb;

  v_normalized_key text;
  v_normalized_items jsonb;

  v_item_count integer;
  v_matched_count integer;

  v_variant_id uuid;
  v_locked_variant_id uuid;

  v_line record;

  v_requested_quantity numeric;
  v_old_received numeric;
  v_new_received numeric;

  v_discount_before numeric;
  v_discount_after numeric;
  v_line_value numeric;

  v_received_value numeric := 0;
  v_affected_rows integer;

  v_all_received boolean;

BEGIN

  -- ----------------------------------------------------------
  -- A. AUTHENTICATION AND INPUT VALIDATION
  -- ----------------------------------------------------------

  v_normalized_key := NULLIF(
    trim(p_idempotency_key),
    ''
  );

  IF auth.uid() IS NULL
     OR p_purchase_id IS NULL
     OR p_items IS NULL
     OR jsonb_typeof(p_items) IS DISTINCT FROM 'array'
     OR v_normalized_key IS NULL
     OR length(v_normalized_key) > 160
  THEN
    RAISE EXCEPTION 'invalid receipt request';
  END IF;

  v_item_count := jsonb_array_length(p_items);

  IF v_item_count < 1 OR v_item_count > 500 THEN
    RAISE EXCEPTION 'invalid receipt items';
  END IF;

  -- Every item must contain a purchase item ID and quantity.

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_items) AS e(item)
    WHERE jsonb_typeof(e.item) IS DISTINCT FROM 'object'
       OR NOT (e.item ? 'purchase_item_id')
       OR NOT (e.item ? 'quantity')
       OR jsonb_typeof(e.item->'purchase_item_id')
            IS DISTINCT FROM 'string'
       OR jsonb_typeof(e.item->'quantity')
            NOT IN ('number', 'string')
  ) THEN
    RAISE EXCEPTION 'invalid receipt items';
  END IF;

  -- Normalize the request so that the same items in a
  -- different order still produce the same idempotency payload.

  SELECT jsonb_agg(
    jsonb_build_object(
      'purchase_item_id', parsed.purchase_item_id,
      'quantity', parsed.quantity
    )
    ORDER BY parsed.purchase_item_id
  )
  INTO v_normalized_items
  FROM (
    SELECT
      (e.item->>'purchase_item_id')::uuid
        AS purchase_item_id,

      (e.item->>'quantity')::numeric
        AS quantity

    FROM jsonb_array_elements(p_items) AS e(item)
  ) AS parsed;

  IF v_normalized_items IS NULL
     OR jsonb_array_length(v_normalized_items) <> v_item_count
  THEN
    RAISE EXCEPTION 'invalid receipt items';
  END IF;

  -- Reject duplicate item IDs and invalid quantities.

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(v_normalized_items)
      AS x(purchase_item_id uuid, quantity numeric)
    GROUP BY x.purchase_item_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'duplicate purchase item';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(v_normalized_items)
      AS x(purchase_item_id uuid, quantity numeric)
    WHERE x.purchase_item_id IS NULL
       OR x.quantity IS NULL
       OR x.quantity <= 0
       OR x.quantity::text IN (
         'NaN',
         'Infinity',
         '-Infinity'
       )
  ) THEN
    RAISE EXCEPTION 'invalid receipt quantity';
  END IF;


  -- ----------------------------------------------------------
  -- B. LOCK PURCHASE AND CHECK ACCESS
  -- ----------------------------------------------------------

  SELECT *
  INTO purchase_row
  FROM public.dokkan_purchases
  WHERE id = p_purchase_id
  FOR UPDATE;

  IF NOT FOUND
     OR NOT private.dokkan_has_role(
       purchase_row.store_id,
       ARRAY[
         'owner',
         'admin',
         'manager',
         'stock_manager'
       ]
     )
     OR NOT private.dokkan_can_branch(
       purchase_row.branch_id
     )
     OR NOT EXISTS (
       SELECT 1
       FROM public.dokkan_branches b
       WHERE b.id = purchase_row.branch_id
         AND b.store_id = purchase_row.store_id
         AND b.status = 'active'
     )
  THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  -- Validate supplier ownership before any stock changes.

  IF purchase_row.supplier_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1
       FROM public.dokkan_suppliers s
       WHERE s.id = purchase_row.supplier_id
         AND s.store_id = purchase_row.store_id
     )
  THEN
    RAISE EXCEPTION 'invalid purchase supplier';
  END IF;


  -- ----------------------------------------------------------
  -- C. IDEMPOTENCY
  -- ----------------------------------------------------------

  PERFORM pg_advisory_xact_lock(
    hashtextextended(
      purchase_row.store_id::text
        || ':purchase-receipt:'
        || v_normalized_key,
      0
    )
  );

  SELECT
    r.id,
    r.purchase_id,
    r.payload
  INTO
    v_receipt_id,
    v_existing_purchase_id,
    v_existing_payload
  FROM public.dokkan_purchase_receipts r
  WHERE r.store_id = purchase_row.store_id
    AND r.idempotency_key = v_normalized_key;

  IF v_receipt_id IS NOT NULL THEN

    IF v_existing_purchase_id
         IS DISTINCT FROM p_purchase_id
       OR v_existing_payload
         IS DISTINCT FROM v_normalized_items
    THEN
      RAISE EXCEPTION 'idempotency key conflict';
    END IF;

    -- Same request: return the original receipt.
    -- Do not add stock or supplier balance again.

    RETURN v_receipt_id;
  END IF;


  -- ----------------------------------------------------------
  -- D. PURCHASE STATUS
  -- ----------------------------------------------------------

  IF purchase_row.status = 'cancelled' THEN
    RAISE EXCEPTION 'cannot receive a cancelled purchase';
  END IF;

  IF purchase_row.status = 'received' THEN
    RAISE EXCEPTION 'purchase already fully received';
  END IF;


  -- ----------------------------------------------------------
  -- E. VERIFY ALL REQUESTED ITEMS BELONG TO THIS PURCHASE
  -- ----------------------------------------------------------

  SELECT count(*)
  INTO v_matched_count
  FROM public.dokkan_purchase_items pi
  JOIN jsonb_to_recordset(v_normalized_items)
    AS x(purchase_item_id uuid, quantity numeric)
    ON x.purchase_item_id = pi.id
  WHERE pi.purchase_id = p_purchase_id;

  IF v_matched_count <> v_item_count THEN
    RAISE EXCEPTION 'invalid purchase item';
  END IF;


  -- ----------------------------------------------------------
  -- F. LOCK VARIANTS IN A DETERMINISTIC ORDER
  -- ----------------------------------------------------------

  FOR v_variant_id IN
    SELECT DISTINCT pi.product_variant_id
    FROM public.dokkan_purchase_items pi
    JOIN jsonb_to_recordset(v_normalized_items)
      AS x(purchase_item_id uuid, quantity numeric)
      ON x.purchase_item_id = pi.id
    WHERE pi.purchase_id = p_purchase_id
    ORDER BY pi.product_variant_id
  LOOP

    v_locked_variant_id := NULL;

    SELECT v.id
    INTO v_locked_variant_id
    FROM public.dokkan_product_variants v
    WHERE v.id = v_variant_id
      AND v.store_id = purchase_row.store_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'invalid purchase item variant';
    END IF;

  END LOOP;


  -- ----------------------------------------------------------
  -- G. CREATE RECEIPT RECORD
  -- ----------------------------------------------------------

  INSERT INTO public.dokkan_purchase_receipts (
    store_id,
    branch_id,
    purchase_id,
    idempotency_key,
    payload,
    created_by
  )
  VALUES (
    purchase_row.store_id,
    purchase_row.branch_id,
    p_purchase_id,
    v_normalized_key,
    v_normalized_items,
    auth.uid()
  )
  RETURNING id INTO v_receipt_id;


  -- ----------------------------------------------------------
  -- H. APPLY ONLY THE REQUESTED QUANTITIES
  -- ----------------------------------------------------------

  FOR v_line IN

    SELECT
      pi.id,
      pi.product_variant_id,
      pi.quantity,
      pi.received_quantity,
      pi.unit_cost,
      pi.discount,
      x.quantity AS requested_quantity

    FROM public.dokkan_purchase_items pi

    JOIN jsonb_to_recordset(v_normalized_items)
      AS x(purchase_item_id uuid, quantity numeric)
      ON x.purchase_item_id = pi.id

    WHERE pi.purchase_id = p_purchase_id

    ORDER BY pi.product_variant_id, pi.id

    FOR UPDATE OF pi

  LOOP

    v_requested_quantity := v_line.requested_quantity;

    v_old_received := COALESCE(
      v_line.received_quantity,
      0
    );

    IF v_line.quantity IS NULL
       OR v_line.quantity <= 0
       OR v_old_received < 0
       OR v_old_received > v_line.quantity
       OR v_requested_quantity >
          (v_line.quantity - v_old_received)
    THEN
      RAISE EXCEPTION 'received quantity exceeds remaining quantity';
    END IF;

    v_new_received :=
      v_old_received + v_requested_quantity;


    -- Validate the discounted line total.

    IF v_line.unit_cost IS NULL
       OR v_line.discount IS NULL
       OR v_line.unit_cost < 0
       OR v_line.discount < 0
       OR (
         (v_line.quantity * v_line.unit_cost)
         - v_line.discount
       ) < 0
    THEN
      RAISE EXCEPTION 'invalid purchase item value';
    END IF;


    -- Calculate the difference between cumulative received
    -- value before and after this receipt.
    --
    -- This prevents rounding drift when a line is received
    -- in several separate operations.

    v_discount_before :=
      v_line.discount
      * (v_old_received / v_line.quantity);

    v_discount_after :=
      v_line.discount
      * (v_new_received / v_line.quantity);

    v_line_value :=
      round(
        (
          v_new_received * v_line.unit_cost
        ) - v_discount_after,
        2
      )
      -
      round(
        (
          v_old_received * v_line.unit_cost
        ) - v_discount_before,
        2
      );

    IF v_line_value < 0 THEN
      RAISE EXCEPTION 'invalid received line value';
    END IF;


    -- Add only the received quantity to inventory movements.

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
      purchase_row.store_id,
      purchase_row.branch_id,
      v_line.product_variant_id,
      'purchase',
      v_requested_quantity,
      p_purchase_id,
      'Partial purchase receipt: ' || v_receipt_id::text,
      auth.uid()
    );


    -- Update the received quantity for this purchase item.

    UPDATE public.dokkan_purchase_items
    SET received_quantity = v_new_received
    WHERE id = v_line.id
      AND purchase_id = p_purchase_id;

    GET DIAGNOSTICS v_affected_rows = ROW_COUNT;

    IF v_affected_rows <> 1 THEN
      RAISE EXCEPTION 'purchase item update failed';
    END IF;

    v_received_value :=
      v_received_value + v_line_value;

  END LOOP;


  -- ----------------------------------------------------------
  -- I. UPDATE SUPPLIER BALANCE BY RECEIVED VALUE ONLY
  -- ----------------------------------------------------------

  IF purchase_row.supplier_id IS NOT NULL
     AND v_received_value > 0
  THEN

    UPDATE public.dokkan_suppliers
    SET
      balance = balance + v_received_value,
      updated_at = now()
    WHERE id = purchase_row.supplier_id
      AND store_id = purchase_row.store_id;

    GET DIAGNOSTICS v_affected_rows = ROW_COUNT;

    IF v_affected_rows <> 1 THEN
      RAISE EXCEPTION 'supplier balance update failed';
    END IF;

  END IF;


  -- ----------------------------------------------------------
  -- J. UPDATE PURCHASE STATUS
  -- ----------------------------------------------------------

  SELECT NOT EXISTS (
    SELECT 1
    FROM public.dokkan_purchase_items pi
    WHERE pi.purchase_id = p_purchase_id
      AND pi.received_quantity < pi.quantity
  )
  INTO v_all_received;

  UPDATE public.dokkan_purchases
  SET
    status = CASE
      WHEN v_all_received THEN 'received'
      ELSE 'partially_received'
    END,

    posted_at = COALESCE(posted_at, now())

  WHERE id = p_purchase_id
    AND store_id = purchase_row.store_id;

  GET DIAGNOSTICS v_affected_rows = ROW_COUNT;

  IF v_affected_rows <> 1 THEN
    RAISE EXCEPTION 'purchase status update failed';
  END IF;


  -- ----------------------------------------------------------
  -- K. AUDIT EVENT
  -- ----------------------------------------------------------

  INSERT INTO public.dokkan_audit_events (
    store_id,
    branch_id,
    action,
    entity_type,
    entity_id,
    actor_id,
    metadata
  )
  VALUES (
    purchase_row.store_id,
    purchase_row.branch_id,
    'partial_receive',
    'purchase',
    p_purchase_id,
    auth.uid(),
    jsonb_build_object(
      'receipt_id', v_receipt_id,
      'items', v_normalized_items,
      'received_value', v_received_value,
      'fully_received', v_all_received
    )
  );


  RETURN v_receipt_id;

END;

$function$;


-- ------------------------------------------------------------
-- 3. RPC PERMISSIONS
-- ------------------------------------------------------------

REVOKE ALL ON FUNCTION
  public.dokkan_receive_purchase_partial(
    uuid,
    jsonb,
    text
  )
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.dokkan_receive_purchase_partial(
    uuid,
    jsonb,
    text
  )
TO authenticated;


-- ------------------------------------------------------------
-- 4. DISABLE THE OLD FULL-RECEIVING RPC
-- ------------------------------------------------------------
-- The application action will be updated to use the new
-- partial-receiving RPC in the next development step.

REVOKE ALL ON FUNCTION
  public.dokkan_receive_purchase(uuid)
FROM PUBLIC, anon, authenticated;


COMMIT;
