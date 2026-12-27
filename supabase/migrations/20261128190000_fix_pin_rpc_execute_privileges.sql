
-- Fix EXECUTE privileges for PIN-protected product and inventory RPCs.
-- Scope: DOKKAN-ATTENDANCE-TEST only.
-- Keep authenticated and service_role access.
-- Remove inherited PUBLIC and explicit anon access.

begin;

revoke execute on function public.dokkan_create_product(
  uuid, text, text, text, text, text, text, text, numeric, numeric, text
) from public, anon;

revoke execute on function public.dokkan_create_product_with_variants(
  uuid, text, text, text, jsonb, text
) from public, anon;

revoke execute on function public.dokkan_add_product_variant(
  uuid, uuid, text, text, text, text, numeric, numeric, text
) from public, anon;

revoke execute on function public.dokkan_update_product_variant(
  uuid, text, text, text, text, numeric, numeric, text
) from public, anon;

revoke execute on function public.dokkan_update_product(
  uuid, text, text, text, text, text
) from public, anon;

revoke execute on function public.dokkan_record_inventory_movement(
  uuid, uuid, uuid, text, numeric, uuid, text
) from public, anon;

-- Explicitly preserve the intended application and service access.
grant execute on function public.dokkan_create_product(
  uuid, text, text, text, text, text, text, text, numeric, numeric, text
) to authenticated, service_role;

grant execute on function public.dokkan_create_product_with_variants(
  uuid, text, text, text, jsonb, text
) to authenticated, service_role;

grant execute on function public.dokkan_add_product_variant(
  uuid, uuid, text, text, text, text, numeric, numeric, text
) to authenticated, service_role;

grant execute on function public.dokkan_update_product_variant(
  uuid, text, text, text, text, numeric, numeric, text
) to authenticated, service_role;

grant execute on function public.dokkan_update_product(
  uuid, text, text, text, text, text
) to authenticated, service_role;

grant execute on function public.dokkan_record_inventory_movement(
  uuid, uuid, uuid, text, numeric, uuid, text
) to authenticated, service_role;

-- Stop the migration if the resulting permissions are not correct.
do $$
declare
  fn record;
begin
  for fn in
    select p.oid, p.proname,
           pg_get_function_identity_arguments(p.oid) as args
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'dokkan_create_product',
        'dokkan_create_product_with_variants',
        'dokkan_add_product_variant',
        'dokkan_update_product_variant',
        'dokkan_update_product',
        'dokkan_record_inventory_movement'
      )
      and pg_get_function_identity_arguments(p.oid) like '%p_pin_token_hash%'
  loop
    if has_function_privilege('anon', fn.oid, 'EXECUTE') then
      raise exception 'Unexpected anon EXECUTE privilege on %.%',
        fn.proname, fn.args;
    end if;

    if not has_function_privilege('authenticated', fn.oid, 'EXECUTE') then
      raise exception 'Missing authenticated EXECUTE privilege on %.%',
        fn.proname, fn.args;
    end if;
  end loop;
end;
$$;

commit;
