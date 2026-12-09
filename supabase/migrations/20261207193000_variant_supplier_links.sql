BEGIN;

-- ============================================================
-- DOKKAN: MULTIPLE SUPPLIERS PER PRODUCT VARIANT
-- TEST FIRST - PIN PROTECTED
--
-- 1. Multiple suppliers for each product variant.
-- 2. Separate purchase cost for each supplier.
-- 3. One default supplier per variant.
-- 4. Preserve existing supplier links and variant costs.
-- 5. Keep direct table access disabled.
-- 6. Require a valid store PIN session for every write.
-- 7. Preserve historical purchase records.
-- ============================================================


-- ------------------------------------------------------------
-- 1. SUPPORTING UNIQUE INDEXES
-- ------------------------------------------------------------

-- Required for composite foreign keys that enforce store scope.

CREATE UNIQUE INDEX IF NOT EXISTS
  dokkan_product_variants_id_store_unique
ON public.dokkan_product_variants (id, store_id);

CREATE UNIQUE INDEX IF NOT EXISTS
  dokkan_suppliers_store_id_id_unique
ON public.dokkan_suppliers (store_id, id);


-- ------------------------------------------------------------
-- 2. SUPPLIER LINKS TABLE
-- ------------------------------------------------------------

CREATE TABLE public.dokkan_variant_suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  store_id uuid NOT NULL,

  product_variant_id uuid NOT NULL,

  supplier_id uuid NOT NULL,

  unit_cost numeric NOT NULL
    CHECK (
      unit_cost >= 0
      AND unit_cost::text NOT IN (
        'NaN',
        'Infinity',
        '-Infinity'
      )
    ),

  is_default boolean NOT NULL DEFAULT false,

  created_at timestamptz NOT NULL DEFAULT now(),

  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT dokkan_variant_suppliers_variant_supplier_unique
    UNIQUE (product_variant_id, supplier_id),

  CONSTRAINT dokkan_variant_suppliers_variant_store_fk
    FOREIGN KEY (product_variant_id, store_id)
    REFERENCES public.dokkan_product_variants (id, store_id)
    ON DELETE CASCADE,

  CONSTRAINT dokkan_variant_suppliers_supplier_store_fk
    FOREIGN KEY (store_id, supplier_id)
    REFERENCES public.dokkan_suppliers (store_id, id)
    ON DELETE RESTRICT
);


-- Only one default supplier per variant.

CREATE UNIQUE INDEX dokkan_variant_suppliers_one_default_idx
ON public.dokkan_variant_suppliers (product_variant_id)
WHERE is_default = true;

CREATE INDEX dokkan_variant_suppliers_store_idx
ON public.dokkan_variant_suppliers (store_id, supplier_id);

CREATE INDEX dokkan_variant_suppliers_variant_idx
ON public.dokkan_variant_suppliers (product_variant_id);


-- ------------------------------------------------------------
-- 3. TABLE SECURITY
-- ------------------------------------------------------------

ALTER TABLE public.dokkan_variant_suppliers
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.dokkan_variant_suppliers
FROM PUBLIC, anon, authenticated;


-- ------------------------------------------------------------
-- 4. MIGRATE EXISTING SUPPLIER LINKS
-- ------------------------------------------------------------
-- Existing product supplier becomes the default supplier
-- for each existing variant.
--
-- Existing variant.cost becomes its supplier unit cost.
-- No stock, purchase, payment, or invoice data is changed.
-- ------------------------------------------------------------

INSERT INTO public.dokkan_variant_suppliers (
  store_id,
  product_variant_id,
  supplier_id,
  unit_cost,
  is_default
)
SELECT
  p.store_id,
  v.id,
  p.supplier_id,
  v.cost,
  true
FROM public.dokkan_products p
JOIN public.dokkan_product_variants v
  ON v.product_id = p.id
 AND v.store_id = p.store_id
JOIN public.dokkan_suppliers s
  ON s.id = p.supplier_id
 AND s.store_id = p.store_id
WHERE p.supplier_id IS NOT NULL
ON CONFLICT (product_variant_id, supplier_id)
DO NOTHING;


-- ------------------------------------------------------------
-- 5. LIST SUPPLIERS FOR A VARIANT
-- ------------------------------------------------------------
-- Read operation:
-- Requires authenticated store membership.
-- Does not require a PIN session.
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dokkan_list_variant_suppliers(
  p_variant_id uuid
)
RETURNS TABLE (
  supplier_id uuid,
  supplier_name text,
  supplier_phone text,
  unit_cost numeric,
  is_default boolean,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store_id uuid;
BEGIN

  IF auth.uid() IS NULL OR p_variant_id IS NULL THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  SELECT v.store_id
  INTO v_store_id
  FROM public.dokkan_product_variants v
  WHERE v.id = p_variant_id;

  IF v_store_id IS NULL
     OR NOT private.dokkan_is_member(v_store_id)
  THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  RETURN QUERY
  SELECT
    vs.supplier_id,
    s.name,
    s.phone,
    vs.unit_cost,
    vs.is_default,
    vs.created_at,
    vs.updated_at
  FROM public.dokkan_variant_suppliers vs
  JOIN public.dokkan_suppliers s
    ON s.id = vs.supplier_id
   AND s.store_id = vs.store_id
  WHERE vs.product_variant_id = p_variant_id
    AND vs.store_id = v_store_id
  ORDER BY
    vs.is_default DESC,
    s.name ASC;

END;
$function$;


-- ------------------------------------------------------------
-- 6. ADD OR UPDATE A VARIANT SUPPLIER
-- ------------------------------------------------------------
-- A valid PIN session is mandatory.
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dokkan_set_variant_supplier(
  p_variant_id uuid,
  p_supplier_id uuid,
  p_unit_cost numeric,
  p_pin_token_hash text,
  p_is_default boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store_id uuid;
  v_link_id uuid;
  v_make_default boolean;
BEGIN

  IF auth.uid() IS NULL
     OR p_variant_id IS NULL
     OR p_supplier_id IS NULL
     OR p_unit_cost IS NULL
     OR p_unit_cost < 0
     OR p_unit_cost::text IN (
       'NaN',
       'Infinity',
       '-Infinity'
     )
  THEN
    RAISE EXCEPTION 'invalid supplier link';
  END IF;


  -- Lock the variant and identify its store.

  SELECT v.store_id
  INTO v_store_id
  FROM public.dokkan_product_variants v
  WHERE v.id = p_variant_id
  FOR UPDATE;

  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'product variant not found';
  END IF;


  -- Require the same PIN session used by product management.

  PERFORM private.dokkan_require_store_section_pin_session(
    v_store_id,
    p_pin_token_hash
  );


  -- Verify the user's store role.

  IF NOT private.dokkan_has_role(
    v_store_id,
    ARRAY[
      'owner',
      'admin',
      'manager',
      'stock_manager'
    ]::text[]
  ) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;


  -- Supplier must belong to this store and be active.

  IF NOT EXISTS (
    SELECT 1
    FROM public.dokkan_suppliers s
    WHERE s.id = p_supplier_id
      AND s.store_id = v_store_id
      AND s.status = 'active'
  ) THEN
    RAISE EXCEPTION 'invalid supplier';
  END IF;


  -- Make the first supplier default automatically.
  -- Keep the current default unless another is selected.

  SELECT
    (
      p_is_default
      OR EXISTS (
        SELECT 1
        FROM public.dokkan_variant_suppliers vs
        WHERE vs.product_variant_id = p_variant_id
          AND vs.store_id = v_store_id
          AND vs.supplier_id = p_supplier_id
          AND vs.is_default = true
      )
      OR NOT EXISTS (
        SELECT 1
        FROM public.dokkan_variant_suppliers vs
        WHERE vs.product_variant_id = p_variant_id
          AND vs.store_id = v_store_id
          AND vs.is_default = true
      )
    )
  INTO v_make_default;


  -- Clear the previous default when necessary.

  IF v_make_default THEN
    UPDATE public.dokkan_variant_suppliers
    SET
      is_default = false,
      updated_at = now()
    WHERE product_variant_id = p_variant_id
      AND store_id = v_store_id;
  END IF;


  -- Insert or update the supplier link.

  INSERT INTO public.dokkan_variant_suppliers (
    store_id,
    product_variant_id,
    supplier_id,
    unit_cost,
    is_default
  )
  VALUES (
    v_store_id,
    p_variant_id,
    p_supplier_id,
    p_unit_cost,
    v_make_default
  )
  ON CONFLICT (product_variant_id, supplier_id)
  DO UPDATE SET
    unit_cost = EXCLUDED.unit_cost,
    is_default = EXCLUDED.is_default,
    updated_at = now()
  RETURNING id INTO v_link_id;


  -- Audit log.

  INSERT INTO public.dokkan_audit_events (
    store_id,
    action,
    entity_type,
    entity_id,
    actor_id,
    metadata
  )
  VALUES (
    v_store_id,
    'update',
    'variant_supplier',
    v_link_id,
    auth.uid(),
    jsonb_build_object(
      'variant_id', p_variant_id,
      'supplier_id', p_supplier_id,
      'unit_cost', p_unit_cost,
      'is_default', v_make_default
    )
  );

  RETURN v_link_id;

END;
$function$;


-- ------------------------------------------------------------
-- 7. REMOVE A SUPPLIER FROM A VARIANT
-- ------------------------------------------------------------
-- A valid PIN session is mandatory.
-- If the removed supplier was default, promote the oldest
-- remaining supplier automatically.
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dokkan_remove_variant_supplier(
  p_variant_id uuid,
  p_supplier_id uuid,
  p_pin_token_hash text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store_id uuid;
  v_was_default boolean;
BEGIN

  IF auth.uid() IS NULL
     OR p_variant_id IS NULL
     OR p_supplier_id IS NULL
  THEN
    RAISE EXCEPTION 'invalid supplier link';
  END IF;


  -- Lock the variant and identify its store.

  SELECT v.store_id
  INTO v_store_id
  FROM public.dokkan_product_variants v
  WHERE v.id = p_variant_id
  FOR UPDATE;

  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'product variant not found';
  END IF;


  -- Require a valid store PIN session.

  PERFORM private.dokkan_require_store_section_pin_session(
    v_store_id,
    p_pin_token_hash
  );


  IF NOT private.dokkan_has_role(
    v_store_id,
    ARRAY[
      'owner',
      'admin',
      'manager',
      'stock_manager'
    ]::text[]
  ) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;


  SELECT vs.is_default
  INTO v_was_default
  FROM public.dokkan_variant_suppliers vs
  WHERE vs.product_variant_id = p_variant_id
    AND vs.supplier_id = p_supplier_id
    AND vs.store_id = v_store_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'supplier link not found';
  END IF;


  DELETE FROM public.dokkan_variant_suppliers
  WHERE product_variant_id = p_variant_id
    AND supplier_id = p_supplier_id
    AND store_id = v_store_id;


  -- Promote the oldest remaining supplier if needed.

  IF v_was_default THEN

    UPDATE public.dokkan_variant_suppliers
    SET
      is_default = true,
      updated_at = now()
    WHERE id = (
      SELECT vs.id
      FROM public.dokkan_variant_suppliers vs
      WHERE vs.product_variant_id = p_variant_id
        AND vs.store_id = v_store_id
      ORDER BY vs.created_at ASC, vs.id ASC
      LIMIT 1
    );

  END IF;


  -- Audit log.

  INSERT INTO public.dokkan_audit_events (
    store_id,
    action,
    entity_type,
    entity_id,
    actor_id,
    metadata
  )
  VALUES (
    v_store_id,
    'update',
    'variant_supplier',
    p_variant_id,
    auth.uid(),
    jsonb_build_object(
      'operation', 'remove_supplier',
      'supplier_id', p_supplier_id
    )
  );

END;
$function$;


-- ------------------------------------------------------------
-- 8. FUNCTION PERMISSIONS
-- ------------------------------------------------------------

REVOKE ALL ON FUNCTION
  public.dokkan_list_variant_suppliers(uuid)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.dokkan_list_variant_suppliers(uuid)
TO authenticated, service_role;


REVOKE ALL ON FUNCTION
  public.dokkan_set_variant_supplier(
    uuid,
    uuid,
    numeric,
    text,
    boolean
  )
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.dokkan_set_variant_supplier(
    uuid,
    uuid,
    numeric,
    text,
    boolean
  )
TO authenticated, service_role;


REVOKE ALL ON FUNCTION
  public.dokkan_remove_variant_supplier(
    uuid,
    uuid,
    text
  )
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.dokkan_remove_variant_supplier(
    uuid,
    uuid,
    text
  )
TO authenticated, service_role;


COMMIT;