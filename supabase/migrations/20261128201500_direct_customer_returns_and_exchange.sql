-- Dokkan: direct customer returns and exchanges with item condition.
-- Apply ONLY to DOKKAN-ATTENDANCE-TEST (project ref: ubjpnpnxrrdhjnsyouyw).
-- This migration preserves legacy requests and return records.

begin;

alter table public.dokkan_sale_return_request_items
  add column if not exists item_condition text not null default 'unknown'
  check (item_condition in ('unknown', 'sellable', 'damaged'));

alter table public.dokkan_sale_return_items
  add column if not exists item_condition text not null default 'unknown'
  check (item_condition in ('unknown', 'sellable', 'damaged'));

-- Allow a cashier (and store admin) to execute an exchange directly in their
-- assigned branch. Keep owner-wide and manager-branch access unchanged.
-- Damaged returned items must not be counted as available replacement stock.
do $migration$
declare
  v_definition text;
  v_old_role text := $old$
  IF NOT (
    private.dokkan_has_role(v_request.store_id, ARRAY['owner']::text[])
    OR (
      private.dokkan_has_role(v_request.store_id, ARRAY['manager']::text[])
      AND private.dokkan_can_branch(v_request.branch_id)
    )
  ) THEN
    RAISE EXCEPTION 'not authorized to decide exchange request';
  END IF;
$old$;
  v_new_role text := $new$
  IF NOT (
    private.dokkan_has_role(v_request.store_id, ARRAY['owner']::text[])
    OR (
      private.dokkan_has_role(v_request.store_id, ARRAY['manager']::text[])
      AND private.dokkan_can_branch(v_request.branch_id)
    )
    OR (
      private.dokkan_has_role(v_request.store_id, ARRAY['admin', 'cashier']::text[])
      AND private.dokkan_can_branch(v_request.branch_id)
    )
  ) THEN
    RAISE EXCEPTION 'not authorized to decide exchange request';
  END IF;
$new$;
  v_old_stock text := $old$
    SELECT coalesce(sum(quantity), 0)
    INTO v_returned_for_variant
    FROM public.dokkan_sale_return_request_items
    WHERE request_id = v_request.id
      AND product_variant_id = v_item.product_variant_id;
$old$;
  v_new_stock text := $new$
    SELECT coalesce(sum(quantity), 0)
    INTO v_returned_for_variant
    FROM public.dokkan_sale_return_request_items
    WHERE request_id = v_request.id
      AND product_variant_id = v_item.product_variant_id
      AND item_condition <> 'damaged';
$new$;
begin
  v_definition := pg_get_functiondef(
    'public.dokkan_decide_sale_exchange(uuid,text,text,text)'::regprocedure
  );

  if position(v_old_role in v_definition) = 0 then
    raise exception 'Could not safely locate exchange authorization block; migration stopped';
  end if;

  if position(v_old_stock in v_definition) = 0 then
    raise exception 'Could not safely locate exchange stock calculation; migration stopped';
  end if;

  v_definition := replace(v_definition, v_old_role, v_new_role);
  v_definition := replace(v_definition, v_old_stock, v_new_stock);

  execute v_definition;
end;
$migration$;

create or replace function public.dokkan_process_sale_return(
  p_sale_id uuid,
  p_items jsonb,
  p_refund_method text default null,
  p_notes text default null,
  p_idempotency_key text default null
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_store_id uuid;
  v_return_id uuid;
  v_existing_id uuid;
  v_plain_items jsonb;
  v_existing_items jsonb;
  v_item_count integer;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;

  if p_sale_id is null
     or p_items is null
     or jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) = 0
     or nullif(trim(p_idempotency_key), '') is null
     or length(trim(p_idempotency_key)) < 8
     or length(trim(p_idempotency_key)) > 120
     or length(coalesce(p_notes, '')) > 1000
  then
    raise exception 'invalid return';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_items) as e(value)
    where jsonb_typeof(e.value->'variant_id') is distinct from 'string'
       or jsonb_typeof(e.value->'quantity') is distinct from 'number'
       or jsonb_typeof(e.value->'item_condition') is distinct from 'string'
       or e.value->>'item_condition' not in ('sellable', 'damaged')
       or (e.value->>'quantity')::numeric <= 0
       or (e.value->>'quantity')::numeric > 1000000
  ) then
    raise exception 'invalid return item or condition';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_items) as e(value)
    group by e.value->>'variant_id'
    having count(*) > 1
  ) then
    raise exception 'duplicate return item';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'variant_id', x.variant_id,
        'quantity', x.quantity
      ) order by x.variant_id
    ),
    '[]'::jsonb
  )
  into v_plain_items
  from (
    select
      (e.value->>'variant_id')::uuid as variant_id,
      (e.value->>'quantity')::numeric as quantity
    from jsonb_array_elements(p_items) as e(value)
  ) x;

  select s.store_id
  into v_store_id
  from public.dokkan_sales s
  where s.id = p_sale_id;

  if v_store_id is null then
    raise exception 'sale not found';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(
      v_store_id::text || ':return:' || trim(p_idempotency_key),
      0
    )
  );

  select r.id
  into v_existing_id
  from public.dokkan_sale_returns r
  where r.store_id = v_store_id
    and r.idempotency_key = trim(p_idempotency_key);

  if v_existing_id is not null then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'variant_id', ri.product_variant_id,
          'quantity', ri.quantity
        ) order by ri.product_variant_id
      ),
      '[]'::jsonb
    )
    into v_existing_items
    from public.dokkan_sale_return_items ri
    where ri.return_id = v_existing_id;

    if v_existing_items is distinct from v_plain_items
       or exists (
         select 1
         from public.dokkan_sale_return_items ri
         join jsonb_to_recordset(p_items) as x(
           variant_id uuid,
           quantity numeric,
           item_condition text
         ) on x.variant_id = ri.product_variant_id
         left join public.dokkan_inventory_movements m
           on m.reference_id = v_existing_id
          and m.product_variant_id = ri.product_variant_id
         where ri.return_id = v_existing_id
           and (
             ri.item_condition is distinct from x.item_condition
             or m.id is null
             or m.movement_type is distinct from
               case when x.item_condition = 'damaged'
                 then 'return_damaged'
                 else 'return'
               end
           )
       )
    then
      raise exception 'idempotency key already used';
    end if;

    return v_existing_id;
  end if;

  v_return_id := public.dokkan_create_sale_return(
    p_sale_id,
    v_plain_items,
    p_refund_method,
    p_notes,
    trim(p_idempotency_key)
  );

  update public.dokkan_sale_return_items ri
  set item_condition = x.item_condition
  from jsonb_to_recordset(p_items) as x(
    variant_id uuid,
    quantity numeric,
    item_condition text
  )
  where ri.return_id = v_return_id
    and ri.product_variant_id = x.variant_id
    and ri.quantity = x.quantity;

  update public.dokkan_inventory_movements m
  set movement_type = case
        when x.item_condition = 'damaged' then 'return_damaged'
        else 'return'
      end,
      note = case
        when x.item_condition = 'damaged' then 'Sale return - damaged item'
        else 'Sale return - sellable item'
      end
  from jsonb_to_recordset(p_items) as x(
    variant_id uuid,
    quantity numeric,
    item_condition text
  )
  where m.reference_id = v_return_id
    and m.product_variant_id = x.variant_id
    and m.movement_type = 'return';

  select count(*)
  into v_item_count
  from public.dokkan_sale_return_items ri
  where ri.return_id = v_return_id
    and ri.item_condition in ('sellable', 'damaged');

  if v_item_count <> jsonb_array_length(p_items) then
    raise exception 'return item condition persistence failed';
  end if;

  return v_return_id;
end;
$function$;

create or replace function public.dokkan_process_sale_exchange(
  p_sale_id uuid,
  p_return_items jsonb,
  p_exchange_items jsonb,
  p_settlement_method text default null,
  p_notes text default null,
  p_idempotency_key text default null
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_store_id uuid;
  v_request_id uuid;
  v_return_id uuid;
  v_existing_request_id uuid;
  v_plain_return_items jsonb;
  v_plain_exchange_items jsonb;
  v_existing_return_items jsonb;
  v_existing_exchange_items jsonb;
  v_existing_return_id uuid;
  v_existing_status text;
  v_item_count integer;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;

  if p_sale_id is null
     or p_return_items is null
     or jsonb_typeof(p_return_items) is distinct from 'array'
     or jsonb_array_length(p_return_items) = 0
     or p_exchange_items is null
     or jsonb_typeof(p_exchange_items) is distinct from 'array'
     or jsonb_array_length(p_exchange_items) = 0
     or nullif(trim(p_idempotency_key), '') is null
     or length(trim(p_idempotency_key)) < 8
     or length(trim(p_idempotency_key)) > 120
     or length(coalesce(p_notes, '')) > 1000
  then
    raise exception 'invalid exchange request';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_return_items) as e(value)
    where jsonb_typeof(e.value->'variant_id') is distinct from 'string'
       or jsonb_typeof(e.value->'quantity') is distinct from 'number'
       or jsonb_typeof(e.value->'item_condition') is distinct from 'string'
       or e.value->>'item_condition' not in ('sellable', 'damaged')
       or (e.value->>'quantity')::numeric <= 0
       or (e.value->>'quantity')::numeric > 1000000
  ) then
    raise exception 'invalid exchange return item or condition';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_exchange_items) as e(value)
    where jsonb_typeof(e.value->'variant_id') is distinct from 'string'
       or jsonb_typeof(e.value->'quantity') is distinct from 'number'
       or (e.value->>'quantity')::numeric <= 0
       or (e.value->>'quantity')::numeric > 1000000
  ) then
    raise exception 'invalid exchange replacement item';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_return_items) as e(value)
    group by e.value->>'variant_id'
    having count(*) > 1
  ) or exists (
    select 1
    from jsonb_array_elements(p_exchange_items) as e(value)
    group by e.value->>'variant_id'
    having count(*) > 1
  ) then
    raise exception 'duplicate exchange item';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'variant_id', x.variant_id,
        'quantity', x.quantity
      ) order by x.variant_id
    ),
    '[]'::jsonb
  )
  into v_plain_return_items
  from (
    select
      (e.value->>'variant_id')::uuid as variant_id,
      (e.value->>'quantity')::numeric as quantity
    from jsonb_array_elements(p_return_items) as e(value)
  ) x;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'variant_id', x.variant_id,
        'quantity', x.quantity
      ) order by x.variant_id
    ),
    '[]'::jsonb
  )
  into v_plain_exchange_items
  from (
    select
      (e.value->>'variant_id')::uuid as variant_id,
      (e.value->>'quantity')::numeric as quantity
    from jsonb_array_elements(p_exchange_items) as e(value)
  ) x;

  select s.store_id
  into v_store_id
  from public.dokkan_sales s
  where s.id = p_sale_id;

  if v_store_id is null then
    raise exception 'sale not found';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(
      v_store_id::text || ':exchange-request:' || trim(p_idempotency_key),
      0
    )
  );

  select r.id
  into v_existing_request_id
  from public.dokkan_sale_return_requests r
  where r.store_id = v_store_id
    and r.idempotency_key = trim(p_idempotency_key);

  if v_existing_request_id is null then
    v_request_id := public.dokkan_request_sale_exchange(
      p_sale_id,
      v_plain_return_items,
      v_plain_exchange_items,
      null,
      p_notes,
      trim(p_idempotency_key)
    );

    update public.dokkan_sale_return_request_items ri
    set item_condition = x.item_condition
    from jsonb_to_recordset(p_return_items) as x(
      variant_id uuid,
      quantity numeric,
      item_condition text
    )
    where ri.request_id = v_request_id
      and ri.product_variant_id = x.variant_id
      and ri.quantity = x.quantity;
  else
    v_request_id := v_existing_request_id;

    if not exists (
      select 1
      from public.dokkan_sale_return_requests r
      where r.id = v_request_id
        and r.sale_id = p_sale_id
        and r.return_type = 'exchange'
    ) then
      raise exception 'idempotency key already used';
    end if;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'variant_id', ri.product_variant_id,
          'quantity', ri.quantity
        ) order by ri.product_variant_id
      ),
      '[]'::jsonb
    )
    into v_existing_return_items
    from public.dokkan_sale_return_request_items ri
    where ri.request_id = v_request_id;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'variant_id', ei.product_variant_id,
          'quantity', ei.quantity
        ) order by ei.product_variant_id
      ),
      '[]'::jsonb
    )
    into v_existing_exchange_items
    from public.dokkan_sale_return_exchange_request_items ei
    where ei.request_id = v_request_id;

    if v_existing_return_items is distinct from v_plain_return_items
       or v_existing_exchange_items is distinct from v_plain_exchange_items
       or exists (
         select 1
         from public.dokkan_sale_return_request_items ri
         join jsonb_to_recordset(p_return_items) as x(
           variant_id uuid,
           quantity numeric,
           item_condition text
         ) on x.variant_id = ri.product_variant_id
         where ri.request_id = v_request_id
           and ri.item_condition is distinct from x.item_condition
       )
    then
      raise exception 'idempotency key already used';
    end if;
  end if;

  select r.status, r.processed_return_id
  into v_existing_status, v_existing_return_id
  from public.dokkan_sale_return_requests r
  where r.id = v_request_id
  for update;

  if v_existing_status = 'rejected' then
    raise exception 'exchange request already rejected';
  end if;

  v_return_id := public.dokkan_decide_sale_exchange(
    v_request_id,
    'approved',
    null,
    p_settlement_method
  );

  update public.dokkan_sale_return_items ri
  set item_condition = qi.item_condition
  from public.dokkan_sale_return_request_items qi
  where qi.request_id = v_request_id
    and ri.return_id = v_return_id
    and ri.product_variant_id = qi.product_variant_id
    and ri.quantity = qi.quantity;

  update public.dokkan_inventory_movements m
  set movement_type = case
        when qi.item_condition = 'damaged' then 'return_damaged'
        else 'return'
      end,
      note = case
        when qi.item_condition = 'damaged' then 'Sale exchange return - damaged item'
        else 'Sale exchange return - sellable item'
      end
  from public.dokkan_sale_return_request_items qi
  where qi.request_id = v_request_id
    and m.reference_id = v_return_id
    and m.product_variant_id = qi.product_variant_id
    and m.movement_type = 'return';

  select count(*)
  into v_item_count
  from public.dokkan_sale_return_items ri
  where ri.return_id = v_return_id
    and ri.item_condition in ('sellable', 'damaged');

  if v_item_count <> jsonb_array_length(p_return_items) then
    raise exception 'exchange item condition persistence failed';
  end if;

  return v_return_id;
end;
$function$;

revoke all on function public.dokkan_process_sale_return(uuid, jsonb, text, text, text)
  from public, anon;
revoke all on function public.dokkan_process_sale_exchange(uuid, jsonb, jsonb, text, text, text)
  from public, anon;

grant execute on function public.dokkan_process_sale_return(uuid, jsonb, text, text, text)
  to authenticated, service_role;
grant execute on function public.dokkan_process_sale_exchange(uuid, jsonb, jsonb, text, text, text)
  to authenticated, service_role;

do $verification$
begin
  if has_function_privilege(
       'anon',
       'public.dokkan_process_sale_return(uuid,jsonb,text,text,text)',
       'EXECUTE'
     )
     or has_function_privilege(
       'anon',
       'public.dokkan_process_sale_exchange(uuid,jsonb,jsonb,text,text,text)',
       'EXECUTE'
     )
  then
    raise exception 'Anonymous execution is not allowed for direct return/exchange RPCs';
  end if;

  if not has_function_privilege(
       'authenticated',
       'public.dokkan_process_sale_return(uuid,jsonb,text,text,text)',
       'EXECUTE'
     )
     or not has_function_privilege(
       'authenticated',
       'public.dokkan_process_sale_exchange(uuid,jsonb,jsonb,text,text,text)',
       'EXECUTE'
     )
  then
    raise exception 'Authenticated execution grants are missing';
  end if;
end;
$verification$;

commit;
