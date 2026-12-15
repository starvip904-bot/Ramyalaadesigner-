
-- Scope supplier balances to branches accessible by the current member.
-- Keeps supplier records store-wide, while calculating each visible balance
-- from purchases in branches the current member is allowed to access.

DO $preflight$
BEGIN
  IF to_regprocedure('public.dokkan_list_suppliers(uuid,text)') IS NULL THEN
    RAISE EXCEPTION
      'Preflight failed: public.dokkan_list_suppliers(uuid,text) does not exist';
  END IF;

  IF to_regprocedure('private.dokkan_can_branch(uuid)') IS NULL THEN
    RAISE EXCEPTION
      'Preflight failed: private.dokkan_can_branch(uuid) does not exist';
  END IF;

  IF to_regprocedure('private.dokkan_is_member(uuid)') IS NULL THEN
    RAISE EXCEPTION
      'Preflight failed: private.dokkan_is_member(uuid) does not exist';
  END IF;
END;
$preflight$;

CREATE OR REPLACE FUNCTION public.dokkan_list_suppliers(
  p_store_id uuid,
  p_search text DEFAULT NULL
)
RETURNS TABLE(
  id uuid,
  name text,
  phone text,
  address text,
  notes text,
  category text,
  balance numeric,
  status text,
  created_at timestamp with time zone
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL
     OR p_store_id IS NULL
     OR NOT private.dokkan_is_member(p_store_id)
  THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  RETURN QUERY
  SELECT
    s.id,
    s.name,
    s.phone,
    s.address,
    s.notes,
    s.category,

    COALESCE(
      (
        SELECT
          COALESCE(
            SUM(
              CASE
                WHEN p.status = 'received' THEN p.total
                ELSE 0
              END
            ),
            0
          )
          -
          COALESCE(SUM(p.amount_paid), 0)
        FROM public.dokkan_purchases p
        WHERE p.store_id = s.store_id
          AND p.supplier_id = s.id
          AND private.dokkan_can_branch(p.branch_id)
      ),
      0
    )::numeric AS balance,

    s.status,
    s.created_at

  FROM public.dokkan_suppliers s

  WHERE s.store_id = p_store_id
    AND (
      p_search IS NULL
      OR s.name ILIKE '%' || p_search || '%'
      OR COALESCE(s.phone, '') ILIKE '%' || p_search || '%'
    )

  ORDER BY s.created_at DESC;
END;
$function$;

REVOKE ALL
ON FUNCTION public.dokkan_list_suppliers(uuid, text)
FROM PUBLIC;

REVOKE ALL
ON FUNCTION public.dokkan_list_suppliers(uuid, text)
FROM anon;

GRANT EXECUTE
ON FUNCTION public.dokkan_list_suppliers(uuid, text)
TO authenticated, service_role;

COMMENT ON FUNCTION public.dokkan_list_suppliers(uuid, text)
IS 'Lists store suppliers and calculates balances only from purchases in branches accessible to the current member.';
