-- Dokkan: sale exchange schema prerequisites.
-- Creates the exchange item and settlement tables.
-- Preserves existing return records and request records.
-- Safe to run more than once.

begin;

-- 1. Add item condition to existing return item tables.

alter table public.dokkan_sale_return_request_items
  add column if not exists item_condition text not null default 'unknown';

alter table public.dokkan_sale_return_items
  add column if not exists item_condition text not null default 'unknown';

do $migration$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.dokkan_sale_return_request_items'::regclass
      and conname = 'dokkan_sale_return_request_items_item_condition_check'
  ) then
    alter table public.dokkan_sale_return_request_items
      add constraint dokkan_sale_return_request_items_item_condition_check
      check (item_condition in ('unknown', 'sellable', 'damaged'));
  end if;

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

-- 2. Exchange items requested by the customer.

create table if not exists public.dokkan_sale_return_exchange_request_items (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null,
  product_variant_id uuid not null,
  quantity numeric(14,3) not null,
  unit_price numeric(14,2) not null,
  amount numeric(14,2),
  created_at timestamptz not null default now(),

  constraint dokkan_sale_return_exchange_request_items_request_id_fkey
    foreign key (request_id)
    references public.dokkan_sale_return_requests(id)
    on delete cascade,

  constraint dokkan_sale_return_exchange_request_items_product_variant_id_fkey
    foreign key (product_variant_id)
    references public.dokkan_product_variants(id),

  constraint dokkan_sale_return_exchange_request_items_quantity_check
    check (quantity > 0),

  constraint dokkan_sale_return_exchange_request_items_unit_price_check
    check (unit_price >= 0),

  constraint dokkan_sale_return_exchange_request_items_unique
    unique (request_id, product_variant_id)
);

create index if not exists dokkan_sale_return_exchange_request_items_variant_idx
  on public.dokkan_sale_return_exchange_request_items(product_variant_id);

-- 3. Exchange items linked to the processed return.

create table if not exists public.dokkan_sale_return_exchange_items (
  id uuid primary key default gen_random_uuid(),
  return_id uuid not null,
  request_id uuid not null,
  product_variant_id uuid not null,
  quantity numeric(14,3) not null,
  unit_price numeric(14,2) not null,
  amount numeric(14,2),
  created_at timestamptz not null default now(),

  constraint dokkan_sale_return_exchange_items_return_id_fkey
    foreign key (return_id)
    references public.dokkan_sale_returns(id)
    on delete cascade,

  constraint dokkan_sale_return_exchange_items_request_id_fkey
    foreign key (request_id)
    references public.dokkan_sale_return_requests(id),

  constraint dokkan_sale_return_exchange_items_product_variant_id_fkey
    foreign key (product_variant_id)
    references public.dokkan_product_variants(id),

  constraint dokkan_sale_return_exchange_items_quantity_check
    check (quantity > 0),

  constraint dokkan_sale_return_exchange_items_unit_price_check
    check (unit_price >= 0),

  constraint dokkan_sale_return_exchange_items_unique
    unique (return_id, product_variant_id),

  constraint dokkan_sale_return_exchange_items_request_variant_unique
    unique (request_id, product_variant_id)
);

create index if not exists dokkan_sale_return_exchange_items_variant_idx
  on public.dokkan_sale_return_exchange_items(product_variant_id);

-- 4. Financial settlement of exchange price differences.

create table if not exists public.dokkan_sale_exchange_settlements (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  sale_id uuid not null,
  branch_id uuid not null,
  request_id uuid not null,
  return_id uuid not null,
  settlement_type text not null,
  amount numeric(14,2) not null,
  payment_method text not null,
  idempotency_key text not null,
  created_by uuid,
  created_at timestamptz not null default now(),

  constraint dokkan_sale_exchange_settlements_sale_id_fkey
    foreign key (sale_id)
    references public.dokkan_sales(id)
    on delete restrict,

  constraint dokkan_sale_exchange_settlements_branch_id_fkey
    foreign key (branch_id)
    references public.dokkan_branches(id)
    on delete restrict,

  constraint dokkan_sale_exchange_settlements_request_id_fkey
    foreign key (request_id)
    references public.dokkan_sale_return_requests(id)
    on delete restrict,

  constraint dokkan_sale_exchange_settlements_return_id_fkey
    foreign key (return_id)
    references public.dokkan_sale_returns(id)
    on delete restrict,

  constraint dokkan_sale_exchange_settlements_created_by_fkey
    foreign key (created_by)
    references auth.users(id)
    on delete set null,

  constraint dokkan_sale_exchange_settlements_amount_check
    check (amount > 0),

  constraint dokkan_sale_exchange_settlements_payment_method_check
    check (payment_method in ('cash', 'card', 'transfer')),

  constraint dokkan_sale_exchange_settlements_settlement_type_check
    check (settlement_type in ('collected', 'refunded')),

  constraint dokkan_sale_exchange_settlements_idempotency_key_key
    unique (idempotency_key),

  constraint dokkan_sale_exchange_settlements_request_id_key
    unique (request_id),

  constraint dokkan_sale_exchange_settlements_return_id_key
    unique (return_id)
);

create index if not exists dokkan_sale_exchange_settlements_store_created_idx
  on public.dokkan_sale_exchange_settlements(store_id, created_at desc);

-- 5. Prevent direct client access to internal exchange tables.
-- Access will be provided through validated database functions.

revoke all on table
  public.dokkan_sale_return_exchange_request_items,
  public.dokkan_sale_return_exchange_items,
  public.dokkan_sale_exchange_settlements
from public, anon, authenticated;

commit;