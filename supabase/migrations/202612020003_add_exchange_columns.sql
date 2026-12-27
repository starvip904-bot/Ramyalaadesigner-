-- Dokkan: add exchange settlement fields to completed return records.
-- This migration intentionally does not reference pending/approval request tables.
-- Prerequisite: 202612020002_create_sale_exchange_tables.sql
-- Safe to run more than once.

begin;

-- Fail clearly if the completed returns table is not available.
do $migration$
begin
  if to_regclass('public.dokkan_sale_returns') is null then
    raise exception
      'Missing public.dokkan_sale_returns. Apply the sale returns base migrations first.';
  end if;
end;
$migration$;

-- Exchange totals and settlement details belong to the completed return record.
alter table public.dokkan_sale_returns
  add column if not exists exchange_difference numeric(14,2)
    not null default 0,
  add column if not exists exchange_payment_method text,
  add column if not exists exchange_difference_direction text
    not null default 'even';

-- Add validation constraints without duplicating existing constraints.
do $migration$
begin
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
