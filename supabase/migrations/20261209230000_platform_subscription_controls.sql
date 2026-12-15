
BEGIN;

-- =========================================================
-- DOKKAN PLATFORM: SAFE SUBSCRIPTION ADMIN CONTROLS
-- Extend paid subscriptions and cancel to permanent Free.
-- No store data is deleted and operational store status
-- is never changed by these functions.
-- =========================================================

CREATE OR REPLACE FUNCTION public.dokkan_platform_extend_subscription(
  p_store_id uuid,
  p_subscription_ends_at timestamptz,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_store public.dokkan_stores%ROWTYPE;
  v_reason text := NULLIF(btrim(p_reason), '');
  v_now timestamptz := clock_timestamp();
BEGIN
  IF v_actor_id IS NULL
     OR private.dokkan_is_platform_owner() IS NOT TRUE THEN
    RAISE EXCEPTION 'not authorized'
      USING ERRCODE = '42501';
  END IF;

  IF p_store_id IS NULL
     OR p_subscription_ends_at IS NULL
     OR p_subscription_ends_at <= v_now THEN
    RAISE EXCEPTION 'invalid subscription extension';
  END IF;

  IF v_reason IS NULL
     OR char_length(v_reason) < 5
     OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'a reason between 5 and 500 characters is required';
  END IF;

  SELECT *
  INTO v_store
  FROM public.dokkan_stores
  WHERE id = p_store_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'store not found';
  END IF;

  IF v_store.plan_code IS NULL
     OR v_store.plan_code = 'free'
     OR v_store.subscription_status <> 'active' THEN
    RAISE EXCEPTION 'only active paid subscriptions can be extended';
  END IF;

  IF v_store.subscription_ends_at IS NULL
     OR p_subscription_ends_at <= v_store.subscription_ends_at THEN
    RAISE EXCEPTION 'new end date must be later than current end date';
  END IF;

  UPDATE public.dokkan_stores
  SET
    subscription_ends_at = p_subscription_ends_at,
    updated_at = v_now
  WHERE id = p_store_id;

  INSERT INTO public.dokkan_platform_audit_events (
    actor_id,
    action,
    entity_type,
    entity_id,
    old_values,
    new_values,
    reason
  )
  VALUES (
    v_actor_id,
    'platform_subscription_extended',
    'store_subscription',
    p_store_id::text,
    jsonb_build_object(
      'plan_code', v_store.plan_code,
      'subscription_status', v_store.subscription_status,
      'subscription_ends_at', v_store.subscription_ends_at
    ),
    jsonb_build_object(
      'plan_code', v_store.plan_code,
      'subscription_status', v_store.subscription_status,
      'subscription_ends_at', p_subscription_ends_at
    ),
    v_reason
  );

  RETURN jsonb_build_object(
    'success', true,
    'store_id', p_store_id,
    'subscription_ends_at', p_subscription_ends_at
  );
END;
$function$;


CREATE OR REPLACE FUNCTION public.dokkan_platform_cancel_paid_subscription(
  p_store_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_store public.dokkan_stores%ROWTYPE;
  v_reason text := NULLIF(btrim(p_reason), '');
  v_now timestamptz := clock_timestamp();
BEGIN
  IF v_actor_id IS NULL
     OR private.dokkan_is_platform_owner() IS NOT TRUE THEN
    RAISE EXCEPTION 'not authorized'
      USING ERRCODE = '42501';
  END IF;

  IF p_store_id IS NULL THEN
    RAISE EXCEPTION 'store id is required';
  END IF;

  IF v_reason IS NULL
     OR char_length(v_reason) < 5
     OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'a reason between 5 and 500 characters is required';
  END IF;

  SELECT *
  INTO v_store
  FROM public.dokkan_stores
  WHERE id = p_store_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'store not found';
  END IF;

  IF v_store.plan_code IS NULL
     OR v_store.plan_code = 'free' THEN
    RAISE EXCEPTION 'store is already on the Free plan';
  END IF;

  -- Switch subscription entitlement to permanent Free.
  -- Preserve operational store status and all store data.
  UPDATE public.dokkan_stores
  SET
    plan_code = 'free',
    subscription_status = 'active',
    subscription_started_at = v_now,
    subscription_ends_at = NULL,
    free_transition_started_at = v_now,
    free_transition_ends_at = NULL,
    updated_at = v_now
  WHERE id = p_store_id;

  INSERT INTO public.dokkan_platform_audit_events (
    actor_id,
    action,
    entity_type,
    entity_id,
    old_values,
    new_values,
    reason
  )
  VALUES (
    v_actor_id,
    'platform_paid_subscription_cancelled_to_free',
    'store_subscription',
    p_store_id::text,
    jsonb_build_object(
      'plan_code', v_store.plan_code,
      'subscription_status', v_store.subscription_status,
      'subscription_started_at', v_store.subscription_started_at,
      'subscription_ends_at', v_store.subscription_ends_at,
      'store_status', v_store.status
    ),
    jsonb_build_object(
      'plan_code', 'free',
      'subscription_status', 'active',
      'subscription_started_at', v_now,
      'subscription_ends_at', NULL,
      'free_transition_started_at', v_now,
      'free_transition_ends_at', NULL,
      'store_status', v_store.status,
      'data_deleted', false
    ),
    v_reason
  );

  RETURN jsonb_build_object(
    'success', true,
    'store_id', p_store_id,
    'plan_code', 'free',
    'data_deleted', false
  );
END;
$function$;


-- Restrict execution to authenticated callers.
-- Both functions independently verify platform-owner status.
REVOKE ALL ON FUNCTION
  public.dokkan_platform_extend_subscription(uuid, timestamptz, text)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.dokkan_platform_extend_subscription(uuid, timestamptz, text)
TO authenticated;

REVOKE ALL ON FUNCTION
  public.dokkan_platform_cancel_paid_subscription(uuid, text)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.dokkan_platform_cancel_paid_subscription(uuid, text)
TO authenticated;

COMMIT;
