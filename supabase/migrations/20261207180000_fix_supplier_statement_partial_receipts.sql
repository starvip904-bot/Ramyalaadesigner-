
-- Fix supplier statement calculations for partial purchase receipts.
-- TEST environment only. Does not modify existing purchase or payment rows.

BEGIN;

CREATE OR REPLACE FUNCTION public.dokkan_get_supplier_statement(
  p_supplier_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  sid uuid;
  supplier_json jsonb;
  invoices_json jsonb;

  received_total numeric := 0;
  paid_total numeric := 0;
  advance_paid numeric := 0;
  unreceived_total numeric := 0;
BEGIN
  IF auth.uid() IS NULL OR p_supplier_id IS NULL THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  SELECT s.store_id
  INTO sid
  FROM public.dokkan_suppliers s
  WHERE s.id = p_supplier_id;

  IF sid IS NULL OR NOT private.dokkan_is_member(sid) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  SELECT jsonb_build_object(
    'id', s.id,
    'name', s.name,
    'phone', s.phone,
    'address', s.address,
    'category', s.category,
    'notes', s.notes
  )
  INTO supplier_json
  FROM public.dokkan_suppliers s
  WHERE s.id = p_supplier_id
    AND s.store_id = sid;

  /*
   * Calculate the actual received value for each purchase.
   * Discounts are allocated proportionally to received quantities,
   * using the same cumulative rounding approach as partial receiving.
   */
  WITH line_values AS (
    SELECT
      p.id AS purchase_id,
      p.store_id,
      p.supplier_id,
      p.branch_id,
      p.status,
      p.amount_paid,
      p.total,

      COALESCE(
        SUM(
          CASE
            WHEN pi.quantity > 0 THEN
              ROUND(
                (
                  COALESCE(pi.received_quantity, 0)
                  * COALESCE(pi.unit_cost, 0)
                )
                -
                (
                  COALESCE(pi.discount, 0)
                  *
                  (
                    COALESCE(pi.received_quantity, 0)
                    / pi.quantity
                  )
                ),
                2
              )
            ELSE 0
          END
        ),
        0
      ) AS received_value,

      COALESCE(
        SUM(
          CASE
            WHEN pi.quantity > 0 THEN
              ROUND(
                (
                  pi.quantity * COALESCE(pi.unit_cost, 0)
                  - COALESCE(pi.discount, 0)
                ),
                2
              )
              -
              ROUND(
                (
                  COALESCE(pi.received_quantity, 0)
                  * COALESCE(pi.unit_cost, 0)
                )
                -
                (
                  COALESCE(pi.discount, 0)
                  *
                  (
                    COALESCE(pi.received_quantity, 0)
                    / pi.quantity
                  )
                ),
                2
              )
            ELSE 0
          END
        ),
        0
      ) AS unreceived_value

    FROM public.dokkan_purchases p
    LEFT JOIN public.dokkan_purchase_items pi
      ON pi.purchase_id = p.id

    WHERE p.store_id = sid
      AND p.supplier_id = p_supplier_id
      AND private.dokkan_can_branch(p.branch_id)

    GROUP BY
      p.id,
      p.store_id,
      p.supplier_id,
      p.branch_id,
      p.status,
      p.amount_paid,
      p.total
  ),
  purchase_values AS (
    SELECT
      lv.*,
      GREATEST(
        COALESCE(lv.amount_paid, 0)
        - lv.received_value,
        0
      ) AS advance_value
    FROM line_values lv
  )
  SELECT
    COALESCE(SUM(pv.received_value), 0),

    COALESCE(SUM(pv.amount_paid), 0),

    COALESCE(SUM(pv.advance_value), 0),

    COALESCE(
      SUM(
        CASE
          WHEN pv.status IN (
            'pending',
            'paid',
            'partially_received'
          )
          THEN pv.unreceived_value
          ELSE 0
        END
      ),
      0
    )

  INTO
    received_total,
    paid_total,
    advance_paid,
    unreceived_total

  FROM purchase_values pv;

  /*
   * Keep invoice details compatible with the existing frontend.
   * The invoice total and unpaid amount remain based on the full invoice.
   */
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'status', p.status,
        'total', p.total,
        'amount_paid', p.amount_paid,
        'remaining', p.total - p.amount_paid,
        'notes', p.notes,
        'created_at', p.created_at,
        'posted_at', p.posted_at,

        'branch',
        jsonb_build_object(
          'id', b.id,
          'name', b.name
        ),

        'payments',
        COALESCE(
          (
            SELECT jsonb_agg(
              jsonb_build_object(
                'id', sp.id,
                'amount', sp.amount,
                'payment_method', sp.payment_method,
                'notes', sp.notes,
                'created_at', sp.created_at
              )
              ORDER BY sp.created_at, sp.id
            )
            FROM public.dokkan_supplier_payments sp
            WHERE sp.purchase_id = p.id
              AND sp.store_id = p.store_id
          ),
          '[]'::jsonb
        )
      )
      ORDER BY p.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO invoices_json

  FROM public.dokkan_purchases p
  JOIN public.dokkan_branches b
    ON b.id = p.branch_id
   AND b.store_id = p.store_id

  WHERE p.store_id = sid
    AND p.supplier_id = p_supplier_id
    AND private.dokkan_can_branch(p.branch_id);

  RETURN jsonb_build_object(
    'supplier', supplier_json,

    'summary', jsonb_build_object(
      'received_invoice_total', received_total,
      'total_paid', paid_total,
      'advance_paid', advance_paid,
      'unreceived_invoice_total', unreceived_total,
      'balance', received_total - paid_total
    ),

    'invoices', invoices_json
  );
END;
$function$;

-- Preserve authenticated access and prevent anonymous execution.
REVOKE EXECUTE
ON FUNCTION public.dokkan_get_supplier_statement(uuid)
FROM PUBLIC, anon;

GRANT EXECUTE
ON FUNCTION public.dokkan_get_supplier_statement(uuid)
TO authenticated, service_role;

COMMIT;
