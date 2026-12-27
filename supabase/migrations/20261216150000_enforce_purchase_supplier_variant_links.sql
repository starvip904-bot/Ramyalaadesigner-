
-- Dokkan: enforce supplier-variant links on purchase items.
-- Protects both purchase creation overloads and any other insert path.
-- Existing purchase records are not modified.

BEGIN;

CREATE OR REPLACE FUNCTION private.dokkan_validate_purchase_item_supplier_link()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_store_id uuid;
  v_supplier_id uuid;
BEGIN
  -- Read and lock the parent purchase.
  SELECT
    p.store_id,
    p.supplier_id
  INTO
    v_store_id,
    v_supplier_id
  FROM public.dokkan_purchases p
  WHERE p.id = NEW.purchase_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_store_id IS NULL
     OR v_supplier_id IS NULL THEN
    RAISE EXCEPTION 'purchase supplier is required';
  END IF;

  -- Supplier must be active and belong to the purchase store.
  IF NOT EXISTS (
    SELECT 1
    FROM public.dokkan_suppliers s
    WHERE s.id = v_supplier_id
      AND s.store_id = v_store_id
      AND s.status = 'active'
  ) THEN
    RAISE EXCEPTION 'invalid purchase supplier';
  END IF;

  -- The selected supplier must be linked to this exact variant
  -- within the same store.
  IF NOT EXISTS (
    SELECT 1
    FROM public.dokkan_variant_suppliers vs
    WHERE vs.store_id = v_store_id
      AND vs.supplier_id = v_supplier_id
      AND vs.product_variant_id = NEW.product_variant_id
  ) THEN
    RAISE EXCEPTION 'purchase variant is not linked to selected supplier';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL
ON FUNCTION private.dokkan_validate_purchase_item_supplier_link()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS dokkan_purchase_item_supplier_link_check
ON public.dokkan_purchase_items;

CREATE TRIGGER dokkan_purchase_item_supplier_link_check
BEFORE INSERT OR UPDATE OF purchase_id, product_variant_id
ON public.dokkan_purchase_items
FOR EACH ROW
EXECUTE FUNCTION private.dokkan_validate_purchase_item_supplier_link();

COMMIT;
