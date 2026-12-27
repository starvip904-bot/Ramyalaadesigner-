
BEGIN;

-- Keep the existing RPC signature for backward compatibility,
-- but never allow product editing to overwrite the calculated average cost.

CREATE OR REPLACE FUNCTION public.dokkan_update_product_variant(
  target_variant_id uuid,
  variant_sku text,
  variant_barcode text,
  variant_size text,
  variant_color text,
  variant_price numeric,
  variant_cost numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  sid uuid;
BEGIN
  SELECT store_id
  INTO sid
  FROM public.dokkan_product_variants
  WHERE id = target_variant_id;

  IF sid IS NULL
     OR NOT private.dokkan_has_role(
       sid,
       ARRAY['owner','admin','manager','stock_manager']
     ) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  IF nullif(trim(variant_sku), '') IS NULL
     OR variant_price IS NULL
     OR variant_price::text IN ('NaN','Infinity','-Infinity')
     OR variant_price < 0 THEN
    RAISE EXCEPTION 'invalid variant';
  END IF;

  UPDATE public.dokkan_product_variants
  SET sku = trim(variant_sku),
      barcode = nullif(trim(variant_barcode), ''),
      size = nullif(trim(variant_size), ''),
      color = nullif(trim(variant_color), ''),
      price = variant_price,
      updated_at = now()
  WHERE id = target_variant_id;

  INSERT INTO public.dokkan_audit_events(
    store_id,
    action,
    entity_type,
    entity_id,
    actor_id
  )
  VALUES (
    sid,
    'update',
    'product_variant',
    target_variant_id,
    auth.uid()
  );
END;
$function$;

-- Verify that the PIN-protected overload remains available
-- only to authenticated users, not anon.
DO $verify$
BEGIN
  IF NOT has_function_privilege(
    'authenticated',
    'public.dokkan_update_product_variant(uuid,text,text,text,text,numeric,numeric,text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'PIN-protected variant update RPC is not executable by authenticated';
  END IF;

  IF has_function_privilege(
    'anon',
    'public.dokkan_update_product_variant(uuid,text,text,text,text,numeric,numeric,text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'anon must not execute the PIN-protected variant update RPC';
  END IF;
END;
$verify$;

COMMIT;
