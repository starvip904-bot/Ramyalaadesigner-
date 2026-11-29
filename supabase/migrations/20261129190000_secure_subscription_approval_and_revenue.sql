BEGIN;

-- =========================================================
-- 1. Secure subscription and upgrade approval
-- =========================================================

CREATE OR REPLACE FUNCTION public.dokkan_approve_subscription_request(
  p_request_id uuid,
  p_verified_amount_egp numeric,
  p_subscription_ends_at timestamptz,
  p_admin_notes text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_request public.dokkan_subscription_requests%ROWTYPE;
  v_store public.dokkan_stores%ROWTYPE;
  v_now timestamptz := clock_timestamp();
  v_effective_ends_at timestamptz;
BEGIN

  -- Platform owner authorization
  IF v_user_id IS NULL
     OR private.dokkan_is_platform_owner() IS NOT TRUE THEN
    RAISE EXCEPTION 'not authorized'
      USING ERRCODE = '42501';
  END IF;

  -- Validate received amount
  IF p_verified_amount_egp IS NULL
     OR p_verified_amount_egp < 0
     OR p_verified_amount_egp > 9999999999.99 THEN
    RAISE EXCEPTION 'invalid verified amount';
  END IF;

  -- Validate notes
  IF p_admin_notes IS NOT NULL
     AND char_length(p_admin_notes) > 1000 THEN
    RAISE EXCEPTION 'admin notes are too long';
  END IF;

  -- Lock request
  SELECT *
  INTO v_request
  FROM public.dokkan_subscription_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND OR v_request.status <> 'pending' THEN
    RAISE EXCEPTION 'request is not pending';
  END IF;

  -- Lock store
  SELECT *
  INTO v_store
  FROM public.dokkan_stores
  WHERE id = v_request.store_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'store not found';
  END IF;

  -- =======================================================
  -- 2. Validate upgrade requests
  -- =======================================================

  IF v_request.request_type = 'upgrade' THEN

    IF v_request.current_plan_code IS NULL
       OR v_request.target_plan_price_egp IS NULL
       OR v_request.upgrade_credit_egp IS NULL
       OR v_request.amount_due_egp IS NULL
       OR v_request.current_subscription_started_at IS NULL
       OR v_request.current_subscription_ends_at IS NULL
       OR v_request.current_subscription_paid_amount_egp IS NULL THEN
      RAISE EXCEPTION 'upgrade calculation data is incomplete';
    END IF;

    IF v_request.current_plan_code <> 'basic'
       OR v_request.requested_plan_code <> 'professional' THEN
      RAISE EXCEPTION 'unsupported upgrade plans';
    END IF;

    IF v_request.target_plan_price_egp <= 0
       OR v_request.upgrade_credit_egp < 0
       OR v_request.current_subscription_paid_amount_egp <= 0
       OR v_request.amount_due_egp < 0 THEN
      RAISE EXCEPTION 'invalid upgrade calculation values';
    END IF;

    -- Verify the stored calculation
    IF v_request.amount_due_egp <>
       greatest(
         0::numeric,
         round(
           v_request.target_plan_price_egp -
           v_request.upgrade_credit_egp,
           2
         )
       ) THEN
      RAISE EXCEPTION 'upgrade calculation mismatch';
    END IF;

    -- The store must still have the exact subscription
    -- on which the upgrade credit was calculated.
    IF v_store.subscription_status <> 'active'
       OR v_store.plan_code IS DISTINCT FROM
          v_request.current_plan_code
       OR v_store.subscription_started_at IS DISTINCT FROM
          v_request.current_subscription_started_at
       OR v_store.subscription_ends_at IS DISTINCT FROM
          v_request.current_subscription_ends_at THEN
      RAISE EXCEPTION 'current subscription changed since upgrade request';
    END IF;

    IF v_store.subscription_ends_at <= v_now THEN
      RAISE EXCEPTION 'current subscription has expired';
    END IF;

    -- The actual received amount must equal the calculated due.
    IF p_verified_amount_egp <> v_request.amount_due_egp THEN
      RAISE EXCEPTION 'upgrade amount mismatch';
    END IF;

    -- Preserve the original billing-cycle end date.
    v_effective_ends_at := v_store.subscription_ends_at;

  ELSIF v_request.request_type = 'subscription' THEN

    IF p_subscription_ends_at IS NULL
       OR p_subscription_ends_at <= v_now THEN
      RAISE EXCEPTION 'invalid subscription end date';
    END IF;

    v_effective_ends_at := p_subscription_ends_at;

  ELSE
    RAISE EXCEPTION 'unsupported subscription request type';
  END IF;

  -- =======================================================
  -- 3. Activate the approved plan
  -- =======================================================

  UPDATE public.dokkan_stores
  SET
    plan_code = v_request.requested_plan_code,
    subscription_status = 'active',
    subscription_started_at = v_now,
    subscription_ends_at = v_effective_ends_at,
    updated_at = v_now
  WHERE id = v_request.store_id;

  -- =======================================================
  -- 4. Record the approved payment
  -- =======================================================

  UPDATE public.dokkan_subscription_requests
  SET
    status = 'approved',
    reviewed_by = v_user_id,
    reviewed_at = v_now,
    verified_amount_egp = p_verified_amount_egp,
    subscription_started_at = v_now,
    subscription_ends_at = v_effective_ends_at,
    admin_notes = NULLIF(trim(p_admin_notes), '')
  WHERE id = p_request_id;

  -- =======================================================
  -- 5. Audit log
  -- =======================================================

  INSERT INTO public.dokkan_audit_events (
    store_id,
    action,
    entity_type,
    entity_id,
    actor_id,
    metadata
  )
  VALUES (
    v_request.store_id,
    'approve',
    'subscription_request',
    p_request_id,
    v_user_id,
    jsonb_build_object(
      'request_type', v_request.request_type,
      'plan_code', v_request.requested_plan_code,
      'verified_amount_egp', p_verified_amount_egp,
      'upgrade_credit_egp', v_request.upgrade_credit_egp,
      'amount_due_egp', v_request.amount_due_egp,
      'subscription_started_at', v_now,
      'subscription_ends_at', v_effective_ends_at
    )
  );

END;
$function$;

-- Keep execution restricted to authenticated callers.
-- The function itself checks platform-owner authorization.
REVOKE ALL ON FUNCTION
  public.dokkan_approve_subscription_request(
    uuid,
    numeric,
    timestamptz,
    text
  )
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.dokkan_approve_subscription_request(
    uuid,
    numeric,
    timestamptz,
    text
  )
TO authenticated;


-- =========================================================
-- 6. Calculate actual platform receipts
-- =========================================================

CREATE OR REPLACE FUNCTION public.dokkan_platform_overview()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_revenue numeric(14,2);
  v_approved_count bigint;
BEGIN

  IF private.dokkan_is_platform_owner() IS NOT TRUE THEN
    RAISE EXCEPTION 'not authorized'
      USING ERRCODE = '42501';
  END IF;

  SELECT
    COALESCE(SUM(verified_amount_egp), 0),
    COUNT(*)
  INTO
    v_revenue,
    v_approved_count
  FROM public.dokkan_subscription_requests
  WHERE status = 'approved'
    AND verified_amount_egp IS NOT NULL;

  RETURN jsonb_build_object(
    'stores',
      (SELECT count(*) FROM public.dokkan_stores),

    'users',
      (SELECT count(*) FROM auth.users),

    'memberships',
      (SELECT count(*) FROM public.dokkan_members),

    'active_subscriptions',
      (
        SELECT count(*)
        FROM public.dokkan_stores
        WHERE subscription_status = 'active'
      ),

    'revenue_egp',
      v_revenue,

    'approved_payment_count',
      v_approved_count
  );

END;
$function$;

REVOKE ALL ON FUNCTION
  public.dokkan_platform_overview()
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.dokkan_platform_overview()
TO authenticated;

COMMIT;