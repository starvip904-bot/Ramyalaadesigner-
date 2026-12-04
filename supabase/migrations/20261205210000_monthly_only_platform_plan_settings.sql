
begin;

-- ============================================================
-- Dokkan: Monthly-only platform plan settings
-- Keeps Free permanent and removes unapproved paid annual prices.
-- Does not modify existing subscriptions or payment requests.
-- ============================================================

-- 1. Update the existing central settings without changing
--    historical subscription requests or active subscriptions.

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

-- 2. Replace the settings update RPC.
--    Only monthly prices are accepted for Basic and Professional.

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

  if jsonb_typeof(p_settings -> 'plans') <> 'object' then
    raise exception 'plans object is required';
  end if;

  if jsonb_typeof(p_settings -> 'addons') <> 'object' then
    raise exception 'addons object is required';
  end if;

  -- Monthly billing only. Annual billing is not approved yet.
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

  -- Validate all required plans.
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

    if jsonb_typeof(v_plan -> 'limits') <> 'object' then
      raise exception 'limits object is required for plan: %', v_plan_code;
    end if;

    if jsonb_typeof(v_plan -> 'features') <> 'array' then
      raise exception 'features array is required for plan: %', v_plan_code;
    end if;

    -- Validate limits.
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
        raise exception
          'missing limit % for plan %',
          v_limit_code,
          v_plan_code;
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

    -- Monthly price must be present and valid.
    v_price := v_plan -> 'monthlyPriceEgp';

    if v_price is null then
      raise exception 'monthly price field is required for plan %',
        v_plan_code;
    end if;

    if jsonb_typeof(v_price) = 'number' then
      if (v_price #>> '{}')::numeric < 0 then
        raise exception 'prices cannot be negative';
      end if;
    elsif jsonb_typeof(v_price) <> 'null' then
      raise exception 'invalid monthly price value';
    end if;

    -- Annual price must be explicitly JSON null.
    if v_plan -> 'annualPriceEgp'
       is distinct from 'null'::jsonb then
      raise exception
        'annual price must remain unset for plan %',
        v_plan_code;
    end if;

    -- Free remains permanently free.
    if v_plan_code = 'free' then
      if jsonb_typeof(v_plan -> 'monthlyPriceEgp') <> 'number'
         or (v_plan ->> 'monthlyPriceEgp')::numeric <> 0
         or v_plan ->> 'billing' is distinct from 'lifetime' then
        raise exception 'Free plan must remain lifetime and free';
      end if;

      -- Free's annualPriceEgp remains zero for legacy compatibility.
      if jsonb_typeof(v_plan -> 'annualPriceEgp') <> 'number'
         or (v_plan ->> 'annualPriceEgp')::numeric <> 0 then
        raise exception 'Free plan annual compatibility value must remain zero';
      end if;
    end if;

    -- Enterprise remains custom-priced.
    if v_plan_code = 'enterprise' then
      if v_plan ->> 'billing' is distinct from 'custom'
         or jsonb_typeof(v_plan -> 'monthlyPriceEgp') <> 'null'
         or jsonb_typeof(v_plan -> 'annualPriceEgp') <> 'null' then
        raise exception 'Enterprise must remain custom-priced';
      end if;
    end if;

    -- Paid plans: approved monthly prices only.
    if v_plan_code in ('basic', 'professional') then
      if jsonb_typeof(v_plan -> 'monthlyPriceEgp') <> 'number'
         or v_plan -> 'annualPriceEgp'
            is distinct from 'null'::jsonb then
        raise exception
          'paid plans require a monthly price and no annual price';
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

  -- Lock the single settings row.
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

  -- Record before/after values.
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

-- 3. Keep function execution restricted to authenticated callers.
--    The function itself enforces platform-owner authorization.

revoke all on function
  public.dokkan_update_platform_plan_settings(jsonb, text)
from public, anon;

grant execute on function
  public.dokkan_update_platform_plan_settings(jsonb, text)
to authenticated;

commit;
