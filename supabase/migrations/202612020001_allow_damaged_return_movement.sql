begin;

-- Allow recording returned damaged items as a distinct inventory movement.
-- Preserve all existing movement types.

alter table public.dokkan_inventory_movements
  drop constraint if exists dokkan_inventory_movements_movement_type_check;

alter table public.dokkan_inventory_movements
  add constraint dokkan_inventory_movements_movement_type_check
  check (
    movement_type = any (
      array[
        'opening'::text,
        'purchase'::text,
        'sale'::text,
        'return'::text,
        'adjustment'::text,
        'transfer_out'::text,
        'transfer_in'::text,
        'damage'::text,
        'return_damaged'::text
      ]
    )
  );

commit;