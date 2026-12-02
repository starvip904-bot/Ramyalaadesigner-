-- Dokkan: add exchange settlement fields.
-- Prerequisites:
-- 1. 202611220002_sale_return_approval_workflow.sql
-- 2. 202612020002_create_sale_exchange_tables.sql
-- Safe to run more than once.

begin;

-- Stop with a clear message if prerequisite tables are missing.
do $migration$
begin
  if to_regclass('public.dokkan_sale_return_requests') is null then
    raise exception
      'Missing dokkan_sale_return_requests. Apply the sale return approval workflow migration first.';
  end if;

  if to_regclass('public.dokkan_sale_returns') is null then
    raise exception
      'Missing dokkan_sale_returns.';
  end if;
end;
$migration$;

-- 1. Exchange fields on pending return/exchange requests.

alter table public.dokkan_sale_return_requests
  add column if not exists exchange_difference numeric(14,2)
    not null default 0,
  add column if not exists exchange_payment_method text,
  add column if not exists exchange_difference_direction text
    not null default 'even';

-- 2. Exchange fields on completed return/exchange records.

alter table public.dokkan_sale_returns
  add column if not exists exchange_difference numeric(14,2)
    not null default 0,
  add column if not exists exchange_payment_method text,
  add column if not exists exchange_difference_direction text
    not null default 'even';

-- 3. Add validation constraints without duplicating existing ones.

do $migration$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.dokkan_sale_return_requests'::regclass
      and conname = 'dokkan_sale_return_requests_exchange_difference_check'
  ) then
    alter table public.dokkan_sale_return_requests
      add constraint dokkan_sale_return_requests_exchange_difference_check
      check (exchange_difference >= 0);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.dokkan_sale_return_requests'::regclass
      and conname = 'dokkan_sale_return_requests_exchange_direction_check'
  ) then
    alter table public.dokkan_sale_return_requests
      add constraint dokkan_sale_return_requests_exchange_direction_check
      check (
        exchange_difference_direction in (
          'customer_pays',
          'customer_refund',
          'even'
        )
      );
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.dokkan_sale_return_requests'::regclass
      and conname = 'dokkan_sale_return_requests_exchange_payment_method_check'
  ) then
    alter table public.dokkan_sale_return_requests
      add constraint dokkan_sale_return_requests_exchange_payment_method_check
      check (
        exchange_payment_method is null
        or exchange_payment_method in ('cash', 'card', 'transfer')
      );
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.dokkan_sale_returns'::regclass
      and conname = 'dokkan_sale_returns_exchange_difference_check'
  ) then
    alter table public.dokkan_sale_returns
      add constraint dokkan_sale_returns_exchange_difference_check
      check (exchange_difference >= 0);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.dokkan_sale_returns'::regclass
      and conname = 'dokkan_sale_returns_exchange_direction_check'
  ) then
    alter table public.dokkan_sale_returns
      add constraint dokkan_sale_returns_exchange_direction_check
      check (
        exchange_difference_direction in (
          'customer_pays',
          'customer_refund',
          'even'
        )
      );
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.dokkan_sale_returns'::regclass
      and conname = 'dokkan_sale_returns_exchange_payment_method_check'
  ) then
    alter table public.dokkan_sale_returns
      add constraint dokkan_sale_returns_exchange_payment_method_check
      check (
        exchange_payment_method is null
        or exchange_payment_method in ('cash', 'card', 'transfer')
      );
  end if;
end;
$migration$;

commit;