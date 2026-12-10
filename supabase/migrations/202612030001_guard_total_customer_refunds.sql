
-- Dokkan: Protect cumulative customer refunds.
-- Total refunds cannot exceed the amount actually paid.
-- Covers ordinary returns and exchange refunds.
-- Original invoice balance is never modified.
-- Sale ownership cannot be changed on existing refund records.

begin;

-- 1. Verify required tables and columns.
do $preflight$
begin
  if to_regclass('public.dokkan_sales') is null then
    raise exception 'Missing table: public.dokkan_sales';
  end if;

  if to_regclass('public.dokkan_sale_returns') is null then
    raise exception 'Missing table: public.dokkan_sale_returns';
  end if;

  if to_regclass('public.dokkan_sale_exchange_settlements') is null then
    raise exception 'Missing table: public.dokkan_sale_exchange_settlements';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'dokkan_sales'
      and column_name in ('id', 'amount_paid')
    group by table_name
    having count(*) = 2
  ) then
    raise exception 'dokkan_sales is missing required columns';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'dokkan_sale_returns'
      and column_name in ('id', 'sale_id', 'refund_amount')
    group by table_name
    having count(*) = 3
  ) then
    raise exception 'dokkan_sale_returns is missing required columns';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'dokkan_sale_exchange_settlements'
      and column_name in ('id', 'sale_id', 'settlement_type', 'amount')
    group by table_name
    having count(*) = 4
  ) then
    raise exception 'Exchange settlements is missing required columns';
  end if;
end
$preflight$;


-- 2. Shared refund protection trigger function.
create or replace function private.dokkan_guard_total_customer_refunds()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_sale_id uuid;
  v_amount_paid numeric;
  v_prior_return_refunds numeric := 0;
  v_prior_exchange_refunds numeric := 0;
  v_new_refund numeric := 0;
  v_total_refunds numeric := 0;
begin

  -- Do not allow an existing refund record to move
  -- from one original invoice to another.
  if tg_op = 'UPDATE' then
    if new.sale_id is distinct from old.sale_id then
      raise exception
        'Changing the original sale on an existing refund record is not allowed'
        using errcode = '23514';
    end if;
  end if;

  v_sale_id := new.sale_id;

  if v_sale_id is null then
    raise exception 'sale_id is required'
      using errcode = '23502';
  end if;

  -- Serialize refund operations for the same invoice.
  select s.amount_paid
    into v_amount_paid
  from public.dokkan_sales as s
  where s.id = v_sale_id
  for update;

  if not found then
    raise exception 'Original sale was not found'
      using errcode = '23503';
  end if;


  -- 3. Ordinary sale return.
  if tg_table_name = 'dokkan_sale_returns' then

    v_new_refund :=
      greatest(coalesce(new.refund_amount, 0), 0);

    select coalesce(sum(r.refund_amount), 0)
      into v_prior_return_refunds
    from public.dokkan_sale_returns as r
    where r.sale_id = v_sale_id
      and r.id is distinct from new.id;

    select coalesce(sum(x.amount), 0)
      into v_prior_exchange_refunds
    from public.dokkan_sale_exchange_settlements as x
    where x.sale_id = v_sale_id
      and x.settlement_type = 'refunded';


  -- 4. Exchange settlement.
  elsif tg_table_name = 'dokkan_sale_exchange_settlements' then

    -- Collected amounts are not customer refunds.
    if new.settlement_type is distinct from 'refunded' then
      return new;
    end if;

    v_new_refund :=
      greatest(coalesce(new.amount, 0), 0);

    select coalesce(sum(r.refund_amount), 0)
      into v_prior_return_refunds
    from public.dokkan_sale_returns as r
    where r.sale_id = v_sale_id;

    select coalesce(sum(x.amount), 0)
      into v_prior_exchange_refunds
    from public.dokkan_sale_exchange_settlements as x
    where x.sale_id = v_sale_id
      and x.settlement_type = 'refunded'
      and x.id is distinct from new.id;

  else
    raise exception
      'Unsupported refund table: %',
      tg_table_name;
  end if;


  -- 5. Calculate all previous refunds plus this operation.
  v_total_refunds :=
      coalesce(v_prior_return_refunds, 0)
    + coalesce(v_prior_exchange_refunds, 0)
    + v_new_refund;


  -- 6. Never refund more than the customer actually paid.
  if v_total_refunds > coalesce(v_amount_paid, 0) then
    raise exception
      'Total customer refunds (%) cannot exceed amount paid (%)',
      v_total_refunds,
      coalesce(v_amount_paid, 0)
      using errcode = '23514';
  end if;

  return new;
end
$function$;


-- 7. Restrict direct execution of the trigger function.
revoke all
on function private.dokkan_guard_total_customer_refunds()
from public, anon, authenticated;


-- 8. Ordinary return trigger.
drop trigger if exists
  dokkan_guard_total_customer_refunds_on_return
on public.dokkan_sale_returns;

create trigger dokkan_guard_total_customer_refunds_on_return
before insert or update of refund_amount, sale_id
on public.dokkan_sale_returns
for each row
execute function private.dokkan_guard_total_customer_refunds();


-- 9. Exchange settlement trigger.
drop trigger if exists
  dokkan_guard_total_customer_refunds_on_exchange_settlement
on public.dokkan_sale_exchange_settlements;

create trigger dokkan_guard_total_customer_refunds_on_exchange_settlement
before insert or update of amount, settlement_type, sale_id
on public.dokkan_sale_exchange_settlements
for each row
execute function private.dokkan_guard_total_customer_refunds();


commit;
