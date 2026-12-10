
-- Dokkan: Direct customer returns and exchanges.
-- Idempotency validates the complete transaction details on retries.
-- No approval workflow for new transactions.
-- Historical approval records are preserved.
-- Does not create a second sale invoice.
-- Does not change the original sale balance during exchange.

begin;

-- =========================================================
-- 1. Validate prerequisite schema
-- =========================================================

do $migration$
begin
  if to_regclass('public.dokkan_sales') is null
     or to_regclass('public.dokkan_sale_items') is null
     or to_regclass('public.dokkan_sale_returns') is null
     or to_regclass('public.dokkan_sale_return_items') is null
     or to_regclass('public.dokkan_sale_return_exchange_items') is null
     or to_regclass('public.dokkan_sale_exchange_settlements') is null
     or to_regclass('public.dokkan_inventory_movements') is null
     or to_regclass('public.dokkan_product_variants') is null
     or to_regclass('public.dokkan_products') is null
     or to_regclass('public.dokkan_audit_events') is null then
    raise exception
      'Missing required Dokkan tables. Apply migrations 001, 002 and 003 first.';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'dokkan_sale_return_items'
      and column_name = 'item_condition'
  ) then
    raise exception
      'Missing item_condition. Apply migration 202612020002 first.';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'dokkan_sale_returns'
      and column_name = 'exchange_difference'
  ) then
    raise exception
      'Missing exchange columns. Apply migration 202612020003 first.';
  end if;
end;
$migration$;


-- =========================================================
-- 2. Compatibility with the old Test schema
-- =========================================================

do $migration$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'dokkan_sale_return_exchange_items'
      and column_name = 'request_id'
  ) then
    alter table public.dokkan_sale_return_exchange_items
      alter column request_id drop not null;
  end if;

  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'dokkan_sale_exchange_settlements'
      and column_name = 'request_id'
  ) then
    alter table public.dokkan_sale_exchange_settlements
      alter column request_id drop not null;
  end if;
end;
$migration$;


-- =========================================================
-- 3. Direct customer refund return
-- =========================================================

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
  v_user_id uuid := auth.uid();
  v_sale public.dokkan_sales%rowtype;
  v_return_id uuid;
  v_existing_id uuid;
  v_existing_sale_id uuid;
  v_existing_type text;
  v_existing_refund_amount numeric(14,2);
  v_existing_refund_method text;
  v_existing_notes text;
  v_item jsonb;
  v_variant_id uuid;
  v_condition text;
  v_expected_items jsonb;
  v_actual_items jsonb;
begin
  if v_user_id is null then
    raise exception 'not authenticated';
  end if;

  if p_sale_id is null
     or p_items is null
     or jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) = 0
     or nullif(trim(p_idempotency_key), '') is null
     or length(trim(p_idempotency_key)) < 8
     or length(trim(p_idempotency_key)) > 120
     or length(coalesce(p_notes, '')) > 1000 then
    raise exception 'invalid return';
  end if;

  if p_refund_method is not null
     and p_refund_method not in ('cash', 'card', 'transfer') then
    raise exception 'invalid refund method';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_items) e
    group by e->>'variant_id'
    having count(*) > 1
  ) then
    raise exception 'duplicate return item';
  end if;

  for v_item in
    select value from jsonb_array_elements(p_items)
  loop
    v_variant_id := nullif(v_item->>'variant_id', '')::uuid;
    v_condition := coalesce(
      nullif(v_item->>'item_condition', ''),
      'sellable'
    );

    if v_variant_id is null
       or coalesce((v_item->>'quantity')::numeric, 0) <= 0
       or v_condition not in ('sellable', 'damaged') then
      raise exception 'invalid return item';
    end if;
  end loop;

  select *
  into v_sale
  from public.dokkan_sales s
  where s.id = p_sale_id
  for update;

  if not found
     or not private.dokkan_has_role(
       v_sale.store_id,
       array['owner', 'admin', 'manager', 'cashier']
     )
     or not private.dokkan_can_branch(v_sale.branch_id) then
    raise exception 'not authorized';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(
      v_sale.store_id::text || ':return:' || trim(p_idempotency_key),
      0
    )
  );

  select
    sr.id,
    sr.sale_id,
    sr.return_type,
    sr.refund_amount,
    sr.refund_method,
    sr.notes
  into
    v_existing_id,
    v_existing_sale_id,
    v_existing_type,
    v_existing_refund_amount,
    v_existing_refund_method,
    v_existing_notes
  from public.dokkan_sale_returns sr
  where sr.store_id = v_sale.store_id
    and sr.idempotency_key = trim(p_idempotency_key);

  if v_existing_id is not null then
    if v_existing_sale_id <> p_sale_id
       or v_existing_type <> 'refund' then
      raise exception 'idempotency key already used';
    end if;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'variant_id', ri.product_variant_id,
          'quantity', ri.quantity,
          'item_condition', ri.item_condition
        )
        order by ri.product_variant_id
      ),
      '[]'::jsonb
    )
    into v_actual_items
    from public.dokkan_sale_return_items ri
    where ri.return_id = v_existing_id;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'variant_id', (e->>'variant_id')::uuid,
          'quantity', (e->>'quantity')::numeric,
          'item_condition',
            coalesce(nullif(e->>'item_condition', ''), 'sellable')
        )
        order by (e->>'variant_id')::uuid
      ),
      '[]'::jsonb
    )
    into v_expected_items
    from jsonb_array_elements(p_items) e;

    if v_actual_items <> v_expected_items then
      raise exception 'idempotency key reused with different return items';
    end if;

    if v_existing_notes is distinct from nullif(trim(p_notes), '')
       or v_existing_refund_method is distinct from
          case
            when coalesce(v_existing_refund_amount, 0) > 0
              then p_refund_method
            else null
          end then
      raise exception
        'idempotency key reused with different return details';
    end if;

    return v_existing_id;
  end if;

  -- Use the established return RPC for refund and receivables accounting.
  v_return_id := public.dokkan_create_sale_return(
    p_sale_id,
    p_items,
    p_refund_method,
    p_notes,
    p_idempotency_key
  );

  -- Persist item condition and classify damaged stock separately.
  for v_item in
    select value from jsonb_array_elements(p_items)
  loop
    v_variant_id := (v_item->>'variant_id')::uuid;
    v_condition := coalesce(
      nullif(v_item->>'item_condition', ''),
      'sellable'
    );

    update public.dokkan_sale_return_items ri
    set item_condition = v_condition
    where ri.return_id = v_return_id
      and ri.product_variant_id = v_variant_id;

    if v_condition = 'damaged' then
      update public.dokkan_inventory_movements m
      set movement_type = 'return_damaged'
      where m.reference_id = v_return_id
        and m.product_variant_id = v_variant_id
        and m.movement_type = 'return';
    end if;
  end loop;

  return v_return_id;
end;
$function$;


-- =========================================================
-- 4. Direct exchange without approval request
-- =========================================================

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
  v_user_id uuid := auth.uid();
  v_sale public.dokkan_sales%rowtype;

  v_return_id uuid;
  v_existing_id uuid;
  v_existing_sale_id uuid;
  v_existing_type text;
  v_existing_exchange_difference numeric(14,2);
  v_existing_exchange_method text;
  v_existing_exchange_direction text;
  v_existing_notes text;

  v_item jsonb;
  v_variant_id uuid;
  v_quantity numeric(14,3);
  v_condition text;

  v_sold_quantity numeric(14,3);
  v_returned_quantity numeric(14,3);

  v_line_base numeric(14,2);
  v_remaining_base numeric(14,2) := 0;
  v_net_remaining_value numeric(14,2) := 0;
  v_line_amount numeric(14,2);

  v_return_total numeric(14,2) := 0;
  v_exchange_total numeric(14,2) := 0;

  v_unit_price numeric(14,2);
  v_stock numeric(14,3);
  v_sellable_return_qty numeric(14,3);

  v_difference numeric(14,2) := 0;
  v_direction text := 'even';
  v_settlement_type text;

  v_product_status text;
  v_item_count integer := 0;
  v_item_index integer := 0;
  v_all_returned boolean := false;

  v_expected_return_items jsonb;
  v_actual_return_items jsonb;
  v_expected_exchange_items jsonb;
  v_actual_exchange_items jsonb;
begin
  if v_user_id is null then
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
     or length(coalesce(p_notes, '')) > 1000 then
    raise exception 'invalid exchange';
  end if;

  if p_settlement_method is not null
     and p_settlement_method not in ('cash', 'card', 'transfer') then
    raise exception 'invalid exchange settlement method';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_return_items) e
    group by e->>'variant_id'
    having count(*) > 1
  ) or exists (
    select 1
    from jsonb_array_elements(p_exchange_items) e
    group by e->>'variant_id'
    having count(*) > 1
  ) then
    raise exception 'duplicate exchange item';
  end if;

  -- Validate return items.
  for v_item in
    select value from jsonb_array_elements(p_return_items)
  loop
    v_variant_id := nullif(v_item->>'variant_id', '')::uuid;
    v_quantity := (v_item->>'quantity')::numeric;
    v_condition := coalesce(
      nullif(v_item->>'item_condition', ''),
      'sellable'
    );

    if v_variant_id is null
       or v_quantity is null
       or v_quantity <= 0
       or v_quantity > 1000000
       or v_condition not in ('sellable', 'damaged') then
      raise exception 'invalid return item';
    end if;
  end loop;

  -- Validate replacement items.
  for v_item in
    select value from jsonb_array_elements(p_exchange_items)
  loop
    v_variant_id := nullif(v_item->>'variant_id', '')::uuid;
    v_quantity := (v_item->>'quantity')::numeric;

    if v_variant_id is null
       or v_quantity is null
       or v_quantity <= 0
       or v_quantity > 1000000 then
      raise exception 'invalid replacement item';
    end if;
  end loop;

  select *
  into v_sale
  from public.dokkan_sales s
  where s.id = p_sale_id
  for update;

  if not found
     or not private.dokkan_has_role(
       v_sale.store_id,
       array['owner', 'admin', 'manager', 'cashier']
     )
     or not private.dokkan_can_branch(v_sale.branch_id) then
    raise exception 'not authorized';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(
      v_sale.store_id::text || ':exchange:' || trim(p_idempotency_key),
      0
    )
  );

  -- Idempotency: locate a prior exchange using this key.
  select
    sr.id,
    sr.sale_id,
    sr.return_type,
    sr.exchange_difference,
    sr.exchange_payment_method,
    sr.exchange_difference_direction,
    sr.notes
  into
    v_existing_id,
    v_existing_sale_id,
    v_existing_type,
    v_existing_exchange_difference,
    v_existing_exchange_method,
    v_existing_exchange_direction,
    v_existing_notes
  from public.dokkan_sale_returns sr
  where sr.store_id = v_sale.store_id
    and sr.idempotency_key = trim(p_idempotency_key);

  if v_existing_id is not null then
    if v_existing_sale_id <> p_sale_id
       or v_existing_type <> 'exchange' then
      raise exception 'idempotency key already used';
    end if;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'variant_id', ri.product_variant_id,
          'quantity', ri.quantity,
          'item_condition', ri.item_condition
        )
        order by ri.product_variant_id
      ),
      '[]'::jsonb
    )
    into v_actual_return_items
    from public.dokkan_sale_return_items ri
    where ri.return_id = v_existing_id;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'variant_id', (e->>'variant_id')::uuid,
          'quantity', (e->>'quantity')::numeric,
          'item_condition',
            coalesce(nullif(e->>'item_condition', ''), 'sellable')
        )
        order by (e->>'variant_id')::uuid
      ),
      '[]'::jsonb
    )
    into v_expected_return_items
    from jsonb_array_elements(p_return_items) e;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'variant_id', ei.product_variant_id,
          'quantity', ei.quantity
        )
        order by ei.product_variant_id
      ),
      '[]'::jsonb
    )
    into v_actual_exchange_items
    from public.dokkan_sale_return_exchange_items ei
    where ei.return_id = v_existing_id;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'variant_id', (e->>'variant_id')::uuid,
          'quantity', (e->>'quantity')::numeric
        )
        order by (e->>'variant_id')::uuid
      ),
      '[]'::jsonb
    )
    into v_expected_exchange_items
    from jsonb_array_elements(p_exchange_items) e;

    if v_actual_return_items <> v_expected_return_items
       or v_actual_exchange_items <> v_expected_exchange_items then
      raise exception 'idempotency key reused with different exchange items';
    end if;

    if v_existing_notes is distinct from nullif(trim(p_notes), '')
       or v_existing_exchange_method is distinct from
          case
            when coalesce(v_existing_exchange_difference, 0) > 0
              then p_settlement_method
            else null
          end then
      raise exception
        'idempotency key reused with different exchange details';
    end if;

    -- Verify that the recorded settlement matches the completed exchange.
    if coalesce(v_existing_exchange_difference, 0) > 0 then
      if not exists (
        select 1
        from public.dokkan_sale_exchange_settlements es
        where es.return_id = v_existing_id
          and es.sale_id = p_sale_id
          and es.payment_method = p_settlement_method
          and es.amount = v_existing_exchange_difference
          and es.settlement_type =
            case
              when v_existing_exchange_direction = 'customer_pays'
                then 'collected'
              when v_existing_exchange_direction = 'customer_refund'
                then 'refunded'
              else null
            end
      ) then
        raise exception 'existing exchange settlement mismatch';
      end if;
    elsif exists (
      select 1
      from public.dokkan_sale_exchange_settlements es
      where es.return_id = v_existing_id
    ) then
      raise exception 'unexpected exchange settlement';
    end if;

    return v_existing_id;
  end if;

  -- Lock all involved variants in deterministic order.
  for v_variant_id in
    select x.variant_id
    from (
      select (e->>'variant_id')::uuid as variant_id
      from jsonb_array_elements(p_return_items) e

      union

      select (e->>'variant_id')::uuid
      from jsonb_array_elements(p_exchange_items) e
    ) x
    order by x.variant_id
  loop
    perform 1
    from public.dokkan_product_variants v
    where v.id = v_variant_id
      and v.store_id = v_sale.store_id
    for update;

    if not found then
      raise exception 'invalid product variant';
    end if;
  end loop;

  -- Validate quantities against the original sale and all prior returns.
  for v_item in
    select value from jsonb_array_elements(p_return_items)
  loop
    v_variant_id := (v_item->>'variant_id')::uuid;
    v_quantity := (v_item->>'quantity')::numeric;

    select coalesce(sum(si.quantity), 0)
    into v_sold_quantity
    from public.dokkan_sale_items si
    where si.sale_id = p_sale_id
      and si.product_variant_id = v_variant_id;

    if v_sold_quantity <= 0 then
      raise exception 'item not found in sale';
    end if;

    select coalesce(sum(ri.quantity), 0)
    into v_returned_quantity
    from public.dokkan_sale_return_items ri
    join public.dokkan_sale_returns sr
      on sr.id = ri.return_id
    where sr.sale_id = p_sale_id
      and ri.product_variant_id = v_variant_id;

    if v_quantity > v_sold_quantity - v_returned_quantity then
      raise exception 'return quantity exceeds available quantity';
    end if;
  end loop;

  -- Determine whether this exchange completes all remaining sale items.
  select not exists (
    select 1
    from (
      select
        si.product_variant_id,
        sum(si.quantity) as sold_quantity
      from public.dokkan_sale_items si
      where si.sale_id = p_sale_id
      group by si.product_variant_id
    ) sold
    where sold.sold_quantity >
      coalesce((
        select sum(ri.quantity)
        from public.dokkan_sale_return_items ri
        join public.dokkan_sale_returns sr
          on sr.id = ri.return_id
        where sr.sale_id = p_sale_id
          and ri.product_variant_id = sold.product_variant_id
      ), 0)
      +
      coalesce((
        select sum((e->>'quantity')::numeric)
        from jsonb_array_elements(p_return_items) e
        where (e->>'variant_id')::uuid = sold.product_variant_id
      ), 0)
  )
  into v_all_returned;

  v_item_count := jsonb_array_length(p_return_items);

  -- Calculate remaining original invoice value using proportional discount.
  select coalesce(sum(
    remaining.line_base
    * (remaining.sold_quantity - remaining.returned_quantity)
    / nullif(remaining.sold_quantity, 0)
  ), 0)
  into v_remaining_base
  from (
    select
      si.product_variant_id,
      sum(si.quantity) as sold_quantity,
      sum(si.unit_price * si.quantity - si.discount) as line_base,
      coalesce((
        select sum(ri.quantity)
        from public.dokkan_sale_return_items ri
        join public.dokkan_sale_returns sr
          on sr.id = ri.return_id
        where sr.sale_id = p_sale_id
          and ri.product_variant_id = si.product_variant_id
      ), 0) as returned_quantity
    from public.dokkan_sale_items si
    where si.sale_id = p_sale_id
    group by si.product_variant_id
  ) remaining;

  select greatest(
    0,
    v_sale.total - coalesce(sum(ri.amount), 0)
  )
  into v_net_remaining_value
  from public.dokkan_sale_return_items ri
  join public.dokkan_sale_returns sr
    on sr.id = ri.return_id
  where sr.sale_id = p_sale_id;

  if v_net_remaining_value is null then
    v_net_remaining_value := greatest(0, v_sale.total);
  end if;

  -- Calculate exact return value.
  v_item_index := 0;
  v_return_total := 0;

  for v_item in
    select value
    from jsonb_array_elements(p_return_items)
    order by (value->>'variant_id')::uuid
  loop
    v_item_index := v_item_index + 1;

    v_variant_id := (v_item->>'variant_id')::uuid;
    v_quantity := (v_item->>'quantity')::numeric;

    select
      sum(si.quantity),
      sum(si.unit_price * si.quantity - si.discount)
    into v_sold_quantity, v_line_base
    from public.dokkan_sale_items si
    where si.sale_id = p_sale_id
      and si.product_variant_id = v_variant_id;

    if v_all_returned and v_item_index = v_item_count then
      v_line_amount := greatest(
        0,
        v_net_remaining_value - v_return_total
      );
    elsif v_remaining_base > 0 then
      v_line_amount := round(
        v_net_remaining_value
        * (v_line_base * v_quantity / v_sold_quantity)
        / v_remaining_base,
        2
      );
    else
      v_line_amount := 0;
    end if;

    v_return_total := v_return_total + v_line_amount;
  end loop;

  if v_return_total > v_net_remaining_value then
    raise exception 'return amount exceeds remaining sale value';
  end if;

  -- Calculate replacement value using current active catalog prices.
  for v_item in
    select value from jsonb_array_elements(p_exchange_items)
  loop
    v_variant_id := (v_item->>'variant_id')::uuid;
    v_quantity := (v_item->>'quantity')::numeric;

    select v.price, p.status
    into v_unit_price, v_product_status
    from public.dokkan_product_variants v
    join public.dokkan_products p
      on p.id = v.product_id
     and p.store_id = v.store_id
    where v.id = v_variant_id
      and v.store_id = v_sale.store_id;

    if not found
       or v_product_status <> 'active'
       or v_unit_price is null
       or v_unit_price < 0 then
      raise exception 'invalid exchange product';
    end if;

    v_exchange_total :=
      v_exchange_total + round(v_unit_price * v_quantity, 2);
  end loop;

  -- Validate replacement stock.
  for v_item in
    select value from jsonb_array_elements(p_exchange_items)
  loop
    v_variant_id := (v_item->>'variant_id')::uuid;
    v_quantity := (v_item->>'quantity')::numeric;

    select coalesce(sum(
      case
        when m.movement_type in (
          'opening', 'purchase', 'return', 'transfer_in'
        ) then m.quantity

        when m.movement_type in (
          'sale', 'transfer_out', 'damage'
        ) then -m.quantity

        when m.movement_type = 'adjustment'
          then m.quantity

        else 0
      end
    ), 0)
    into v_stock
    from public.dokkan_inventory_movements m
    where m.store_id = v_sale.store_id
      and m.branch_id = v_sale.branch_id
      and m.product_variant_id = v_variant_id;

    select coalesce(sum((e->>'quantity')::numeric), 0)
    into v_sellable_return_qty
    from jsonb_array_elements(p_return_items) e
    where (e->>'variant_id')::uuid = v_variant_id
      and coalesce(
        nullif(e->>'item_condition', ''),
        'sellable'
      ) = 'sellable';

    if v_stock + v_sellable_return_qty < v_quantity then
      raise exception 'insufficient replacement stock';
    end if;
  end loop;

  -- Calculate the difference.
  v_difference := round(v_exchange_total - v_return_total, 2);

  if v_difference > 0 then
    v_direction := 'customer_pays';
    v_settlement_type := 'collected';
  elsif v_difference < 0 then
    v_direction := 'customer_refund';
    v_settlement_type := 'refunded';
  else
    v_direction := 'even';
  end if;

  if v_difference <> 0 and p_settlement_method is null then
    raise exception 'exchange settlement method required';
  end if;

  -- Create one completed exchange record.
  insert into public.dokkan_sale_returns (
    store_id,
    sale_id,
    branch_id,
    return_type,
    refund_amount,
    applied_to_balance,
    refund_method,
    notes,
    created_by,
    idempotency_key,
    exchange_difference,
    exchange_payment_method,
    exchange_difference_direction
  )
  values (
    v_sale.store_id,
    p_sale_id,
    v_sale.branch_id,
    'exchange',
    0,
    0,
    null,
    nullif(trim(p_notes), ''),
    v_user_id,
    trim(p_idempotency_key),
    abs(v_difference),
    case
      when v_difference <> 0 then p_settlement_method
      else null
    end,
    v_direction
  )
  returning id into v_return_id;

  -- Insert returned items and their stock movements.
  v_item_index := 0;
  v_return_total := 0;

  for v_item in
    select value
    from jsonb_array_elements(p_return_items)
    order by (value->>'variant_id')::uuid
  loop
    v_item_index := v_item_index + 1;

    v_variant_id := (v_item->>'variant_id')::uuid;
    v_quantity := (v_item->>'quantity')::numeric;
    v_condition := coalesce(
      nullif(v_item->>'item_condition', ''),
      'sellable'
    );

    select
      sum(si.quantity),
      sum(si.unit_price * si.quantity - si.discount)
    into v_sold_quantity, v_line_base
    from public.dokkan_sale_items si
    where si.sale_id = p_sale_id
      and si.product_variant_id = v_variant_id;

    if v_all_returned and v_item_index = v_item_count then
      v_line_amount := greatest(
        0,
        v_net_remaining_value - v_return_total
      );
    elsif v_remaining_base > 0 then
      v_line_amount := round(
        v_net_remaining_value
        * (v_line_base * v_quantity / v_sold_quantity)
        / v_remaining_base,
        2
      );
    else
      v_line_amount := 0;
    end if;

    insert into public.dokkan_sale_return_items (
      return_id,
      product_variant_id,
      quantity,
      amount,
      item_condition
    )
    values (
      v_return_id,
      v_variant_id,
      v_quantity,
      v_line_amount,
      v_condition
    );

    insert into public.dokkan_inventory_movements (
      store_id,
      branch_id,
      product_variant_id,
      movement_type,
      quantity,
      reference_id,
      note,
      created_by
    )
    values (
      v_sale.store_id,
      v_sale.branch_id,
      v_variant_id,
      case
        when v_condition = 'damaged' then 'return_damaged'
        else 'return'
      end,
      v_quantity,
      v_return_id,
      case
        when v_condition = 'damaged'
          then 'Damaged item returned during exchange'
        else 'Sellable item returned during exchange'
      end,
      v_user_id
    );

    v_return_total := v_return_total + v_line_amount;
  end loop;

  -- Insert replacement items.
  for v_item in
    select value from jsonb_array_elements(p_exchange_items)
  loop
    v_variant_id := (v_item->>'variant_id')::uuid;
    v_quantity := (v_item->>'quantity')::numeric;

    select v.price
    into v_unit_price
    from public.dokkan_product_variants v
    where v.id = v_variant_id
      and v.store_id = v_sale.store_id;

    v_line_amount := round(v_unit_price * v_quantity, 2);

    insert into public.dokkan_sale_return_exchange_items (
      return_id,
      product_variant_id,
      quantity,
      unit_price,
      amount
    )
    values (
      v_return_id,
      v_variant_id,
      v_quantity,
      v_unit_price,
      v_line_amount
    );

    insert into public.dokkan_inventory_movements (
      store_id,
      branch_id,
      product_variant_id,
      movement_type,
      quantity,
      reference_id,
      note,
      created_by
    )
    values (
      v_sale.store_id,
      v_sale.branch_id,
      v_variant_id,
      'sale',
      v_quantity,
      v_return_id,
      'Replacement item issued in exchange',
      v_user_id
    );
  end loop;

  -- Record the financial difference separately.
  if v_difference <> 0 then
    insert into public.dokkan_sale_exchange_settlements (
      store_id,
      sale_id,
      branch_id,
      return_id,
      settlement_type,
      amount,
      payment_method,
      idempotency_key,
      created_by
    )
    values (
      v_sale.store_id,
      p_sale_id,
      v_sale.branch_id,
      v_return_id,
      v_settlement_type,
      abs(v_difference),
      p_settlement_method,
      trim(p_idempotency_key),
      v_user_id
    );
  end if;

  -- Audit event.
  insert into public.dokkan_audit_events (
    store_id,
    branch_id,
    actor_id,
    action,
    entity_type,
    entity_id,
    metadata
  )
  values (
    v_sale.store_id,
    v_sale.branch_id,
    v_user_id,
    'sale_exchange',
    'sale_return',
    v_return_id,
    jsonb_build_object(
      'sale_id', p_sale_id,
      'return_total', v_return_total,
      'exchange_total', v_exchange_total,
      'difference', abs(v_difference),
      'difference_direction', v_direction,
      'settlement_method',
        case
          when v_difference <> 0 then p_settlement_method
          else null
        end,
      'original_sale_balance_unchanged', true,
      'approval_required', false
    )
  );

  return v_return_id;
end;
$function$;


-- =========================================================
-- 5. Function permissions
-- =========================================================

revoke all on function
  public.dokkan_process_sale_return(uuid, jsonb, text, text, text)
from public, anon;

revoke all on function
  public.dokkan_process_sale_exchange(uuid, jsonb, jsonb, text, text, text)
from public, anon;

grant execute on function
  public.dokkan_process_sale_return(uuid, jsonb, text, text, text)
to authenticated;

grant execute on function
  public.dokkan_process_sale_exchange(uuid, jsonb, jsonb, text, text, text)
to authenticated;

commit;
