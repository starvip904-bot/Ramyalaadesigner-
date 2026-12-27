
-- Platform audit log administration
-- Read-only, platform-owner-only access to existing audit events.

CREATE OR REPLACE FUNCTION public.dokkan_platform_audit_events_admin(
  p_search text DEFAULT NULL,
  p_action text DEFAULT NULL,
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  actor_id uuid,
  actor_email text,
  action text,
  entity_type text,
  entity_id text,
  store_name text,
  old_values jsonb,
  new_values jsonb,
  reason text,
  created_at timestamptz,
  total_count bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_search text := NULLIF(btrim(p_search), '');
  v_action text := NULLIF(btrim(p_action), '');
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  IF v_actor_id IS NULL
     OR private.dokkan_is_platform_owner() IS NOT TRUE THEN
    RAISE EXCEPTION 'not authorized'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    e.id,
    e.actor_id,
    u.email::text AS actor_email,
    e.action,
    e.entity_type,
    e.entity_id,
    s.name AS store_name,
    e.old_values,
    e.new_values,
    e.reason,
    e.created_at,
    COUNT(*) OVER() AS total_count
  FROM public.dokkan_platform_audit_events AS e
  LEFT JOIN auth.users AS u
    ON u.id = e.actor_id
  LEFT JOIN public.dokkan_stores AS s
    ON s.id::text = e.entity_id
   AND e.entity_type IN ('store', 'store_subscription')
  WHERE
    (v_action IS NULL OR e.action = v_action)
    AND (
      v_search IS NULL
      OR e.action ILIKE '%' || v_search || '%'
      OR e.entity_type ILIKE '%' || v_search || '%'
      OR COALESCE(e.entity_id, '') ILIKE '%' || v_search || '%'
      OR COALESCE(e.reason, '') ILIKE '%' || v_search || '%'
      OR COALESCE(s.name, '') ILIKE '%' || v_search || '%'
      OR COALESCE(u.email, '') ILIKE '%' || v_search || '%'
    )
  ORDER BY e.created_at DESC, e.id DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$function$;

REVOKE ALL ON FUNCTION public.dokkan_platform_audit_events_admin(text, text, integer, integer)
  FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.dokkan_platform_audit_events_admin(text, text, integer, integer)
  TO authenticated;
