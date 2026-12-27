
begin;

-- ============================================================
-- Dokkan: Monthly-only platform plan settings
-- Free remains permanent.
-- Paid plans are monthly-only.
-- Enterprise remains custom-priced.
-- Existing annual subscriptions and requests are preserved.
-- ============================================================

-- 1. Update central settings without changing existing plan limits.
-- Free keeps its zero annual compatibility value.
-- Paid plans no longer have annual prices.

update public.dokkan_platform_plan_settings
set
  settings = jsonb_set(
    jsonb_set(
      jsonb_set(
        jsonb_set(
          settings,
          '{plans,basic,annualPriceEgp}',
          'null'::jsonb,
          true
        ),
        '{plans,professional,annualPriceEgp}',
        'null'::jsonb,
        true
      ),
      '{annualDiscountPercent}',
      'null'::jsonb,
      true
    ),
    '{billingCycles}',
    '{"monthly":"شهري"}'::jsonb,
    true
  ),
  version = version + 1,
  updated_at = now()
where singleton = true;

-- 2. Merchant-facing subscription plan catalog.
-- Access remains authenticated-only.

create or replace function public.dokkan_get_public_subscription_plan_catalog()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_settings jsonb;
  v_plans jsonb;
begin
  if auth.uid() is null then
    raise exception 'authenticated user required'
      using errcode = '42501';
  end if;

  select settings
  into v_settings
  from public.dokkan_platform_plan_settings
  where singleton = true;

  if v_settings is null then
    raise exception 'platform plan settings not initialized';
  end if;

  v_plans := v_settings -> 'plans';

  v_plans := jsonb_set(
    v_plans,
    '{basic,annualPriceEgp}',
    'null'::jsonb,
    true
  );

  v_plans := jsonb_set(
    v_plans,
    '{professional,annualPriceEgp}',
    'null'::jsonb,
    true
  );

  return jsonb_build_object(
    'currency',
    v_settings -> 'currency',

    'currencyLabel',
    v_settings -> 'currencyLabel',

    'billingCycles',
    '{"monthly":"شهري"}'::jsonb,

    'annualDiscountPercent',
    'null'::jsonb,

    'plans',
    v_plans,

    'addons',
    v_settings -> 'addons'
  );
end;
$function$;

revoke all on function
  public.dokkan_get_public_subscription_plan_catalog()
from public, anon;

grant execute on function
  public.dokkan_get_public_subscription_plan_catalog()
to authenticated;

-- 3. Platform-owner settings update.
-- Paid plans must use monthly billing and null annual prices.

create or replace function public.dokkan_update_platform_plan_settings(
  p_settings jsonb,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_old_settings jsonb;
  v_new_settings jsonb;
  v_actor_id uuid;
  v_version bigint;
  v_reason text;

  v_plan_code text;
  v_limit_code text;
  v_plan jsonb;
  v_addon_code text;
  v_addon jsonb;
  v_price jsonb;
  v_limit jsonb;
begin
  if not private.dokkan_is_platform_owner() then
    raise exception 'not authorized'
      using errcode = '42501';
  end if;

  v_actor_id := auth.uid();
  v_reason := nullif(btrim(coalesce(p_reason, '')), '');

  if v_actor_id is null then
    raise exception 'authenticated platform owner required'
      using errcode = '42501';
  end if;

  if p_settings is null
     or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'settings must be a JSON object';
  end if;

  if jsonb_typeof(p_settings -> 'plans') <> 'object'
     or jsonb_typeof(p_settings -> 'addons') <> 'object' then
    raise exception 'plans and addons objects are required';
  end if;

  if jsonb_typeof(p_settings -> 'billingCycles') <> 'object'
     or nullif(
       btrim(p_settings -> 'billingCycles' ->> 'monthly'),
       ''
     ) is null
     or p_settings -> 'billingCycles' ? 'annual' then
    raise exception 'only monthly billing is currently supported';
  end if;

  if p_settings -> 'annualDiscountPercent'
     is distinct from 'null'::jsonb then
    raise exception 'annual discount must remain unset';
  end if;

  foreach v_plan_code in array array[
    'free',
    'basic',
    'professional',
    'enterprise'
  ]
  loop
    v_plan := p_settings -> 'plans' -> v_plan_code;

    if v_plan is null
       or jsonb_typeof(v_plan) <> 'object' then
      raise exception 'missing plan definition: %', v_plan_code;
    end if;

    if v_plan ->> 'code' is distinct from v_plan_code then
      raise exception 'invalid plan code: %', v_plan_code;
    end if;

    if nullif(btrim(v_plan ->> 'name'), '') is null then
      raise exception 'plan name is required: %', v_plan_code;
    end if;

    if nullif(btrim(v_plan ->> 'billing'), '') is null then
      raise exception 'plan billing is required: %', v_plan_code;
    end if;

    if jsonb_typeof(v_plan -> 'limits') <> 'object'
       or jsonb_typeof(v_plan -> 'features') <> 'array' then
      raise exception 'invalid limits or features for plan %',
        v_plan_code;
    end if;

    foreach v_limit_code in array array[
      'stores',
      'branches',
      'users',
      'products',
      'storageGb'
    ]
    loop
      v_limit := v_plan -> 'limits' -> v_limit_code;

      if v_limit is null then
        raise exception 'missing limit % for plan %',
          v_limit_code, v_plan_code;
      end if;

      if jsonb_typeof(v_limit) = 'number' then
        if (v_limit #>> '{}')::numeric < 0 then
          raise exception 'plan limits cannot be negative';
        end if;
      elsif jsonb_typeof(v_limit) = 'string' then
        if v_limit #>> '{}' not in (
          'unlimited',
          'custom',
          'pending'
        ) then
          raise exception 'invalid text plan limit';
        end if;
      else
        raise exception 'invalid plan limit type';
      end if;
    end loop;

    v_price := v_plan -> 'monthlyPriceEgp';

    if v_price is null then
      raise exception 'monthly price field is required for %',
        v_plan_code;
    end if;

    if jsonb_typeof(v_price) = 'number' then
      if (v_price #>> '{}')::numeric < 0 then
        raise exception 'prices cannot be negative';
      end if;
    elsif jsonb_typeof(v_price) <> 'null' then
      raise exception 'invalid monthly price value';
    end if;

    -- Free must remain permanent and free.
    if v_plan_code = 'free' then
      if v_plan ->> 'billing' is distinct from 'lifetime'
         or jsonb_typeof(v_plan -> 'monthlyPriceEgp') <> 'number'
         or (v_plan ->> 'monthlyPriceEgp')::numeric <> 0
         or jsonb_typeof(v_plan -> 'annualPriceEgp') <> 'number'
         or (v_plan ->> 'annualPriceEgp')::numeric <> 0 then
        raise exception 'Free plan must remain lifetime and free';
      end if;

    -- Basic and Professional must be monthly-only.
    elsif v_plan_code in ('basic', 'professional') then
      if v_plan ->> 'billing' is distinct from 'monthly' then
        raise exception
          'Basic and Professional plans must use monthly billing';
      end if;

      if jsonb_typeof(v_plan -> 'monthlyPriceEgp') <> 'number'
         or v_plan -> 'annualPriceEgp'
            is distinct from 'null'::jsonb then
        raise exception
          'paid plans require a monthly price and null annual price';
      end if;

    -- Enterprise remains custom-priced.
    elsif v_plan_code = 'enterprise' then
      if v_plan ->> 'billing' is distinct from 'custom'
         or jsonb_typeof(v_plan -> 'monthlyPriceEgp') <> 'null'
         or v_plan -> 'annualPriceEgp'
            is distinct from 'null'::jsonb then
        raise exception 'Enterprise must remain custom-priced';
      end if;
    end if;
  end loop;

  -- Validate required add-ons.
  foreach v_addon_code in array array[
    'extra_branch',
    'extra_user',
    'extra_storage_10gb'
  ]
  loop
    v_addon := p_settings -> 'addons' -> v_addon_code;

    if v_addon is null
       or jsonb_typeof(v_addon) <> 'object' then
      raise exception 'missing add-on: %', v_addon_code;
    end if;

    if v_addon ->> 'code' is distinct from v_addon_code then
      raise exception 'invalid add-on code: %', v_addon_code;
    end if;

    if nullif(btrim(v_addon ->> 'name'), '') is null then
      raise exception 'add-on name is required: %', v_addon_code;
    end if;

    if jsonb_typeof(v_addon -> 'priceEgp') <> 'number'
       or (v_addon ->> 'priceEgp')::numeric < 0 then
      raise exception 'invalid add-on price: %', v_addon_code;
    end if;
  end loop;

  select settings
  into v_old_settings
  from public.dokkan_platform_plan_settings
  where singleton = true
  for update;

  if v_old_settings is null then
    raise exception 'platform plan settings not initialized';
  end if;

  v_new_settings := p_settings;

  update public.dokkan_platform_plan_settings
  set
    settings = v_new_settings,
    version = version + 1,
    updated_by = v_actor_id,
    updated_at = now()
  where singleton = true
  returning version into v_version;

  insert into public.dokkan_platform_audit_events (
    actor_id,
    action,
    entity_type,
    entity_id,
    old_values,
    new_values,
    reason
  )
  values (
    v_actor_id,
    'platform_plan_settings_updated',
    'platform_plan_settings',
    'singleton',
    v_old_settings,
    v_new_settings,
    v_reason
  );

  return jsonb_build_object(
    'success', true,
    'version', v_version,
    'updatedAt', now()
  );
end;
$function$;

revoke all on function
  public.dokkan_update_platform_plan_settings(jsonb, text)
from public, anon;

grant execute on function
  public.dokkan_update_platform_plan_settings(jsonb, text)
to authenticated;

-- 4. New subscription requests are monthly-only.
-- Only the store owner may create a request.
-- Supports active stores and pending-payment stores.
-- Existing annual requests remain unchanged.
-- The existing unique index prevents multiple open requests
-- for the same store.

create or replace function public.dokkan_create_subscription_request(
  p_plan_code text,
  p_proof_mime_type text,
  p_billing_cycle text,
  p_claimed_amount_egp numeric default null
)
returns table (
  request_id uuid,
  proof_path text
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_store_id uuid;
  v_request_id uuid := gen_random_uuid();
  v_extension text;
  v_path text;
begin
  if v_user_id is null then
    raise exception 'not authenticated';
  end if;

  if p_plan_code is null
     or p_plan_code not in (
       'basic',
       'professional',
       'enterprise'
     ) then
    raise exception 'invalid subscription plan';
  end if;

  if p_billing_cycle is distinct from 'monthly' then
    raise exception 'only monthly subscription requests are supported';
  end if;

  if p_claimed_amount_egp is not null
     and (
       p_claimed_amount_egp < 0
       or p_claimed_amount_egp > 9999999999.99
       or p_claimed_amount_egp = 'NaN'::numeric
     ) then
    raise exception 'invalid claimed amount';
  end if;

  case p_proof_mime_type
    when 'image/jpeg' then v_extension := 'jpg';
    when 'image/png' then v_extension := 'png';
    when 'image/webp' then v_extension := 'webp';
    when 'application/pdf' then v_extension := 'pdf';
    else
      raise exception 'unsupported proof file type';
  end case;

  select m.store_id
  into v_store_id
  from public.dokkan_members as m
  join public.dokkan_stores as s
    on s.id = m.store_id
  where m.user_id = v_user_id
    and m.status = 'active'
    and m.role = 'owner'
    and (
      s.status = 'active'
      or (
        s.status = 'inactive'
        and s.subscription_status = 'pending_payment'
      )
    )
  order by m.created_at
  limit 1;

  if v_store_id is null then
    raise exception 'eligible store owner membership required';
  end if;

  if (
    select count(*)
    from public.dokkan_members as m
    join public.dokkan_stores as s
      on s.id = m.store_id
    where m.user_id = v_user_id
      and m.status = 'active'
      and m.role = 'owner'
      and (
        s.status = 'active'
        or (
          s.status = 'inactive'
          and s.subscription_status = 'pending_payment'
        )
      )
  ) <> 1 then
    raise exception 'exactly one eligible store is required';
  end if;

  v_path :=
    v_store_id::text || '/' ||
    v_request_id::text || '/' ||
    gen_random_uuid()::text || '.' ||
    v_extension;

  insert into public.dokkan_subscription_requests (
    id,
    store_id,
    requested_plan_code,
    billing_cycle,
    status,
    proof_path,
    proof_mime_type,
    claimed_amount_egp,
    created_by
  )
  values (
    v_request_id,
    v_store_id,
    p_plan_code,
    'monthly',
    'draft',
    v_path,
    p_proof_mime_type,
    p_claimed_amount_egp,
    v_user_id
  );

  insert into public.dokkan_audit_events (
    store_id,
    action,
    entity_type,
    entity_id,
    actor_id,
    metadata
  )
  values (
    v_store_id,
    'create',
    'subscription_request',
    v_request_id,
    v_user_id,
    jsonb_build_object(
      'plan_code', p_plan_code,
      'billing_cycle', 'monthly',
      'status', 'draft'
    )
  );

  return query
  select v_request_id, v_path;
end;
$function$;

revoke all on function
  public.dokkan_create_subscription_request(text, text, text, numeric)
from public, anon;

grant execute on function
  public.dokkan_create_subscription_request(text, text, text, numeric)
to authenticated;

commit;
