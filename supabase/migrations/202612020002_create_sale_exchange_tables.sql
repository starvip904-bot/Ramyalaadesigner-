-- Dokkan: direct sale exchange schema.
-- This migration supports completed exchanges only.
-- It deliberately does not reference any pending/approval request tables.
-- Apply after 202612020001_allow_damaged_return_movement.sql.
-- Safe to run more than once.

begin;

-- 1. Record the condition of returned items on completed return records.
alter table public.dokkan_sale_return_items
  add column if not exists item_condition text not null default 'unknown';

do $migration$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.dokkan_sale_return_items'::regclass
      and conname = 'dokkan_sale_return_items_item_condition_check'
  ) then
    alter table public.dokkan_sale_return_items
      add constraint dokkan_sale_return_items_item_condition_check
      check (item_condition in ('unknown', 'sellable', 'damaged'));
  end if;
end;
$migration$;

-- 2. Replacement items attached to the completed return/exchange record.
create table if not exists public.dokkan_sale_return_exchange_items (
  id uuid primary key default gen_random_uuid(),
  return_id uuid not null,
  product_variant_id uuid not null,
  quantity numeric(14,3) not null,
  unit_price numeric(14,2) not null,
  amount numeric(14,2) not null,
  created_at timestamptz not null default now(),

  constraint dokkan_sale_return_exchange_items_return_id_fkey
    foreign key (return_id)
    references public.dokkan_sale_returns(id)
    on delete cascade,

  constraint dokkan_sale_return_exchange_items_product_variant_id_fkey
    foreign key (product_variant_id)
    references public.dokkan_product_variants(id),

  constraint dokkan_sale_return_exchange_items_quantity_check
    check (quantity > 0),

  constraint dokkan_sale_return_exchange_items_unit_price_check
    check (unit_price >= 0),

  constraint dokkan_sale_return_exchange_items_amount_check
    check (amount >= 0),

  constraint dokkan_sale_return_exchange_items_return_variant_key
    unique (return_id, product_variant_id)
);

create index if not exists dokkan_sale_return_exchange_items_variant_idx
  on public.dokkan_sale_return_exchange_items(product_variant_id);

create index if not exists dokkan_sale_return_exchange_items_return_idx
  on public.dokkan_sale_return_exchange_items(return_id);

-- 3. Financial settlement of a completed exchange price difference.
-- A row is written only when the customer pays or receives a non-zero difference.
create table if not exists public.dokkan_sale_exchange_settlements (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  sale_id uuid not null,
  branch_id uuid not null,
  return_id uuid not null,
  settlement_type text not null,
  amount numeric(14,2) not null,
  payment_method text not null,
  idempotency_key text not null,
  created_by uuid,
  created_at timestamptz not null default now(),

  constraint dokkan_sale_exchange_settlements_store_id_fkey
    foreign key (store_id)
    references public.dokkan_stores(id)
    on delete cascade,

  constraint dokkan_sale_exchange_settlements_sale_id_fkey
    foreign key (sale_id)
    references public.dokkan_sales(id)
    on delete restrict,

  constraint dokkan_sale_exchange_settlements_branch_id_fkey
    foreign key (branch_id)
    references public.dokkan_branches(id)
    on delete restrict,

  constraint dokkan_sale_exchange_settlements_return_id_fkey
    foreign key (return_id)
    references public.dokkan_sale_returns(id)
    on delete restrict,

  constraint dokkan_sale_exchange_settlements_created_by_fkey
    foreign key (created_by)
    references auth.users(id)
    on delete set null,

  constraint dokkan_sale_exchange_settlements_type_check
    check (settlement_type in ('collected', 'refunded')),

  constraint dokkan_sale_exchange_settlements_amount_check
    check (amount > 0),

  constraint dokkan_sale_exchange_settlements_method_check
    check (payment_method in ('cash', 'card', 'transfer')),

  constraint dokkan_sale_exchange_settlements_idempotency_key_key
    unique (idempotency_key),

  constraint dokkan_sale_exchange_settlements_return_id_key
    unique (return_id)
);

create index if not exists dokkan_sale_exchange_settlements_store_created_idx
  on public.dokkan_sale_exchange_settlements(store_id, created_at desc);

-- 4. These tables are written/read only through validated server-side RPCs.
revoke all on table
  public.dokkan_sale_return_exchange_items,
  public.dokkan_sale_exchange_settlements
from public, anon, authenticated;

commit;
