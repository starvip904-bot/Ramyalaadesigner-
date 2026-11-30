
-- Dokkan Platform Phase 3
-- Read-only store details and subscriber directory.
-- No store data is modified by this migration.

CREATE OR REPLACE FUNCTION public.dokkan_platform_store_detail(
  p_store_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_result jsonb;
BEGIN
  IF NOT private.dokkan_is_platform_owner() THEN
    RAISE EXCEPTION 'not authorized'
      USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'store', to_jsonb(s),
    'members',
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', m.id,
              'user_id', m.user_id,
              'display_name',
                COALESCE(
                  NULLIF(m.display_name, ''),
                  NULLIF(u.raw_user_meta_data ->> 'display_name', ''),
                  'مستخدم بدون اسم'
                ),
              'email', u.email,
              'role', m.role,
              'status', m.status,
              'created_at', m.created_at
            )
            ORDER BY m.created_at ASC
          )
          FROM public.dokkan_members AS m
          LEFT JOIN auth.users AS u
            ON u.id = m.user_id
          WHERE m.store_id = s.id
        ),
        '[]'::jsonb
      )
  )
  INTO v_result
  FROM public.dokkan_stores AS s
  WHERE s.id = p_store_id;

  IF v_result IS NULL THEN
    RAISE EXCEPTION 'store not found'
      USING ERRCODE = 'P0002';
  END IF;

  RETURN v_result;
END;
$function$;


CREATE OR REPLACE FUNCTION public.dokkan_platform_subscribers()
RETURNS TABLE (
  store_id uuid,
  store_name text,
  user_id uuid,
  email text,
  display_name text,
  member_role text,
  member_status text,
  joined_at timestamptz,
  last_sign_in_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF NOT private.dokkan_is_platform_owner() THEN
    RAISE EXCEPTION 'not authorized'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    m.store_id,
    s.name,
    m.user_id,
    u.email::text,
    COALESCE(
      NULLIF(m.display_name, ''),
      NULLIF(u.raw_user_meta_data ->> 'display_name', ''),
      'مستخدم بدون اسم'
    ),
    m.role,
    m.status,
    m.created_at,
    u.last_sign_in_at
  FROM public.dokkan_members AS m
  INNER JOIN public.dokkan_stores AS s
    ON s.id = m.store_id
  LEFT JOIN auth.users AS u
    ON u.id = m.user_id
  ORDER BY m.created_at DESC
  LIMIT 500;
END;
$function$;


REVOKE ALL ON FUNCTION
  public.dokkan_platform_store_detail(uuid)
  FROM PUBLIC, anon;

REVOKE ALL ON FUNCTION
  public.dokkan_platform_subscribers()
  FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.dokkan_platform_store_detail(uuid)
  TO authenticated;

GRANT EXECUTE ON FUNCTION
  public.dokkan_platform_subscribers()
  TO authenticated;
