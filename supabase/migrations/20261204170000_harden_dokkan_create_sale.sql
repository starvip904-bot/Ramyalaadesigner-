
-- Dokkan: Harden POS sale creation
-- Target: TEST / integration validation first.
-- Does not apply itself to any database.

ALTER TABLE public.dokkan_sales
ADD COLUMN IF NOT EXISTS request_fingerprint text;

COMMENT ON COLUMN public.dokkan_sales.request_fingerprint IS
'SHA-256 fingerprint of the original sale request, used to prevent idempotency-key reuse with different payloads.';

CREATE OR REPLACE FUNCTION public.dokkan_create_sale(
  p_store_id uuid,
  p_branch_id uuid,
  p_items jsonb,
  p_discount_percent numeric DEFAULT 0,
  p_amount_paid numeric DEFAULT 0,
  p_payment_method text DEFAULT 'cash'::text,
  p_customer_id uuid DEFAULT NULL::uuid,
  p_notes text DEFAULT NULL::text,
  p_idempotency_key text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_sale_id uuid;
  v_existing_fingerprint text;
  v_request_fingerprint text;

  v_user_id uuid := auth.uid();

  v_subtotal numeric(14,2) := 0;
  v_discount numeric(14,2) := 0;
  v_taxable_amount numeric(14,2) := 0;
  v_tax_rate numeric := 0;
  v_tax_amount numeric(14,2) := 0;
  v_tax_enabled boolean := false;
  v_total numeric(14,2) := 0;
  v_remaining numeric(14,2) := 0;

  v_item jsonb;
  v_variant_id uuid;
  v_quantity numeric(14,3);
  v_unit_price numeric(14,2);
  v_line_discount numeric(14,2);
  v_stock numeric(14,3);
  v_product_status text;
BEGIN
  -- Authentication
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  -- Basic request validation
  IF p_store_id IS NULL
     OR p_branch_id IS NULL
     OR p_items IS NULL
     OR jsonb_typeof(p_items) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_items) = 0
     OR p_discount_percent IS NULL
     OR p_discount_percent < 0
     OR p_discount_percent > 100
     OR p_amount_paid IS NULL
     OR p_amount_paid < 0
     OR p_payment_method IS NULL
     OR p_payment_method NOT IN ('cash','card','wallet','transfer')
     OR p_idempotency_key IS NULL
     OR length(trim(p_idempotency_key)) < 8
     OR length(trim(p_idempotency_key)) > 120
  THEN
    RAISE EXCEPTION 'invalid sale';
  END IF;

  IF p_notes IS NOT NULL AND length(p_notes) > 1000 THEN
    RAISE EXCEPTION 'invalid sale notes';
  END IF;

  -- Store, role, branch and active-branch validation
  IF NOT private.dokkan_has_role(
       p_store_id,
       ARRAY['owner','admin','manager','cashier']
     )
     OR NOT private.dokkan_can_branch(p_branch_id)
     OR NOT EXISTS (
       SELECT 1
       FROM public.dokkan_branches b
       WHERE b.id = p_branch_id
         AND b.store_id = p_store_id
         AND b.status = 'active'
     )
  THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  -- Customer must belong to the same store
  IF p_customer_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1
       FROM public.dokkan_customers c
       WHERE c.id = p_customer_id
         AND c.store_id = p_store_id
         AND c.status = 'active'
     )
  THEN
    RAISE EXCEPTION 'invalid customer';
  END IF;

  -- Validate every item before casting JSON values.
  FOR v_item IN
    SELECT value
    FROM jsonb_array_elements(p_items)
  LOOP
    IF jsonb_typeof(v_item) IS DISTINCT FROM 'object'
       OR COALESCE(v_item->>'variant_id','') !~*
          '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR COALESCE(v_item->>'quantity','') !~
          '^[0-9]+([.][0-9]+)?$'
       OR (
         COALESCE(v_item->>'discount','0') !~
         '^[0-9]+([.][0-9]+)?$'
       )
    THEN
      RAISE EXCEPTION 'invalid sale item';
    END IF;

    v_quantity := (v_item->>'quantity')::numeric;
    v_line_discount := COALESCE(
      (v_item->>'discount')::numeric,
      0
    );

    IF v_quantity <= 0
       OR v_quantity > 1000000
       OR v_line_discount <> 0
    THEN
      RAISE EXCEPTION 'invalid quantity or line discount';
    END IF;
  END LOOP;

  -- No duplicate variants in the same invoice
  IF EXISTS (
    SELECT 1
    FROM (
      SELECT (e->>'variant_id')::uuid AS variant_id
      FROM jsonb_array_elements(p_items) e
    ) items
    GROUP BY items.variant_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'duplicate sale item';
  END IF;

  -- Fingerprint the complete request.
  -- JSONB normalizes object key ordering.
  v_request_fingerprint := encode(
    extensions.digest(
      convert_to(
        jsonb_build_object(
          'store_id', p_store_id,
          'branch_id', p_branch_id,
          'items', p_items,
          'discount_percent', p_discount_percent,
          'payment_method', p_payment_method,
          'customer_id', p_customer_id,
          'notes', NULLIF(trim(p_notes), '')
        )::text,
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );

  -- Serialize requests sharing the same store/key.
  PERFORM pg_advisory_xact_lock(
    hashtextextended(
      p_store_id::text || ':' || trim(p_idempotency_key),
      0
    )
  );

  -- Idempotency: same key is only reusable for the same request.
  SELECT s.id, s.request_fingerprint
  INTO v_sale_id, v_existing_fingerprint
  FROM public.dokkan_sales s
  WHERE s.store_id = p_store_id
    AND s.idempotency_key = trim(p_idempotency_key)
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing_fingerprint IS NULL
       OR v_existing_fingerprint <> v_request_fingerprint
    THEN
      RAISE EXCEPTION 'idempotency key conflict';
    END IF;

    RETURN v_sale_id;
  END IF;

  -- Lock all variants in deterministic order.
  FOR v_variant_id IN
    SELECT (e->>'variant_id')::uuid
    FROM jsonb_array_elements(p_items) e
    ORDER BY (e->>'variant_id')::uuid
  LOOP
    PERFORM 1
    FROM public.dokkan_product_variants v
    WHERE v.id = v_variant_id
      AND v.store_id = p_store_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'invalid product variant';
    END IF;
  END LOOP;

  -- Calculate subtotal and validate products and stock.
  FOR v_item IN
    SELECT value
    FROM jsonb_array_elements(p_items)
  LOOP
    v_variant_id := (v_item->>'variant_id')::uuid;
    v_quantity := (v_item->>'quantity')::numeric;

    SELECT v.price, p.status
    INTO v_unit_price, v_product_status
    FROM public.dokkan_product_variants v
    JOIN public.dokkan_products p
      ON p.id = v.product_id
     AND p.store_id = v.store_id
    WHERE v.id = v_variant_id
      AND v.store_id = p_store_id;

    IF NOT FOUND
       OR v_product_status <> 'active'
       OR v_unit_price IS NULL
       OR v_unit_price < 0
    THEN
      RAISE EXCEPTION 'invalid product';
    END IF;

    SELECT COALESCE(
      SUM(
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
      ),
      0
    )
    INTO v_stock
    FROM public.dokkan_inventory_movements m
    WHERE m.store_id = p_store_id
      AND m.branch_id = p_branch_id
      AND m.product_variant_id = v_variant_id;

    IF v_stock < v_quantity THEN
      RAISE EXCEPTION 'insufficient stock';
    END IF;

    v_line_discount := COALESCE(
      (v_item->>'discount')::numeric,
      0
    );

    v_subtotal :=
      v_subtotal + (v_unit_price * v_quantity);
  END LOOP;

  -- Invoice discount
  v_discount :=
    ROUND(v_subtotal * (p_discount_percent / 100), 2);

  v_taxable_amount :=
    GREATEST(0, v_subtotal - v_discount);

  -- Tax settings; also handle a store without a settings row.
  SELECT
    COALESCE(ss.tax_enabled, false),
    COALESCE(ss.tax_rate, 0)
  INTO v_tax_enabled, v_tax_rate
  FROM public.dokkan_store_settings ss
  WHERE ss.store_id = p_store_id;

  v_tax_enabled := COALESCE(v_tax_enabled, false);
  v_tax_rate := COALESCE(v_tax_rate, 0);

  IF NOT v_tax_enabled THEN
    v_tax_rate := 0;
  END IF;

  IF v_tax_rate < 0 OR v_tax_rate > 100 THEN
    RAISE EXCEPTION 'invalid tax settings';
  END IF;

  v_tax_amount :=
    ROUND(v_taxable_amount * (v_tax_rate / 100), 2);

  v_total := v_taxable_amount + v_tax_amount;

  -- Dokkan does not support partial sale payments.
  -- The database always records full payment.
  p_amount_paid := v_total;
  v_remaining := 0;

  INSERT INTO public.dokkan_sales (
    store_id,
    branch_id,
    customer_id,
    subtotal,
    discount,
    tax_enabled,
    tax_rate,
    tax_amount,
    total,
    amount_paid,
    remaining,
    payment_method,
    status,
    notes,
    created_by,
    idempotency_key,
    request_fingerprint
  )
  VALUES (
    p_store_id,
    p_branch_id,
    p_customer_id,
    v_subtotal,
    v_discount,
    v_tax_enabled,
    v_tax_rate,
    v_tax_amount,
    v_total,
    v_total,
    0,
    p_payment_method,
    'completed',
    NULLIF(trim(p_notes), ''),
    v_user_id,
    trim(p_idempotency_key),
    v_request_fingerprint
  )
  RETURNING id INTO v_sale_id;

  -- Insert invoice items and stock movements.
  FOR v_item IN
    SELECT value
    FROM jsonb_array_elements(p_items)
  LOOP
    v_variant_id := (v_item->>'variant_id')::uuid;
    v_quantity := (v_item->>'quantity')::numeric;

    SELECT v.price
    INTO v_unit_price
    FROM public.dokkan_product_variants v
    WHERE v.id = v_variant_id
      AND v.store_id = p_store_id;

    v_line_discount := COALESCE(
      (v_item->>'discount')::numeric,
      0
    );

    INSERT INTO public.dokkan_sale_items (
      sale_id,
      product_variant_id,
      quantity,
      unit_price,
      discount
    )
    VALUES (
      v_sale_id,
      v_variant_id,
      v_quantity,
      v_unit_price,
      v_line_discount
    );

    INSERT INTO public.dokkan_inventory_movements (
      store_id,
      branch_id,
      product_variant_id,
      movement_type,
      quantity,
      reference_id,
      created_by
    )
    VALUES (
      p_store_id,
      p_branch_id,
      v_variant_id,
      'sale',
      v_quantity,
      v_sale_id,
      v_user_id
    );
  END LOOP;

  -- Audit event
  INSERT INTO public.dokkan_audit_events (
    store_id,
    branch_id,
    action,
    entity_type,
    entity_id,
    actor_id
  )
  VALUES (
    p_store_id,
    p_branch_id,
    'create',
    'sale',
    v_sale_id,
    v_user_id
  );

  RETURN v_sale_id;
END;
$function$;

-- Preserve the current execution model.
REVOKE ALL ON FUNCTION public.dokkan_create_sale(
  uuid, uuid, jsonb, numeric, numeric, text, uuid, text, text
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.dokkan_create_sale(
  uuid, uuid, jsonb, numeric, numeric, text, uuid, text, text
) TO authenticated, service_role;
