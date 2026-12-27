-- 1) منع إنشاء فاتورة شراء جديدة بدون مورد.
-- لا نحذف ولا نعدّل الفواتير القديمة التي لا تحتوي على مورد.
CREATE OR REPLACE FUNCTION private.dokkan_require_purchase_supplier()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.supplier_id IS NULL THEN
    RAISE EXCEPTION 'purchase supplier is required'
      USING ERRCODE = '23502';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS dokkan_purchases_require_supplier
ON public.dokkan_purchases;

CREATE TRIGGER dokkan_purchases_require_supplier
BEFORE INSERT OR UPDATE OF supplier_id
ON public.dokkan_purchases
FOR EACH ROW
EXECUTE FUNCTION private.dokkan_require_purchase_supplier();


-- 2) قراءة روابط الموردين وتكاليفهم لكل متغيرات منتجات المتجر
-- في استدعاء واحد، مع التحقق من عضوية المستخدم.
CREATE OR REPLACE FUNCTION public.dokkan_list_store_variant_suppliers(
  p_store_id uuid
)
RETURNS TABLE (
  product_variant_id uuid,
  supplier_id uuid,
  unit_cost numeric,
  is_default boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL
     OR p_store_id IS NULL
     OR NOT private.dokkan_is_member(p_store_id)
  THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  RETURN QUERY
  SELECT
    vs.product_variant_id,
    vs.supplier_id,
    vs.unit_cost,
    vs.is_default
  FROM public.dokkan_variant_suppliers vs
  JOIN public.dokkan_suppliers s
    ON s.id = vs.supplier_id
   AND s.store_id = vs.store_id
  JOIN public.dokkan_product_variants v
    ON v.id = vs.product_variant_id
   AND v.store_id = vs.store_id
  WHERE vs.store_id = p_store_id
    AND s.status = 'active'
  ORDER BY
    vs.product_variant_id,
    vs.is_default DESC,
    s.name ASC;
END;
$function$;

REVOKE ALL
ON FUNCTION public.dokkan_list_store_variant_suppliers(uuid)
FROM PUBLIC, anon;

GRANT EXECUTE
ON FUNCTION public.dokkan_list_store_variant_suppliers(uuid)
TO authenticated, service_role;

REVOKE ALL
ON FUNCTION private.dokkan_require_purchase_supplier()
FROM PUBLIC, anon, authenticated;
