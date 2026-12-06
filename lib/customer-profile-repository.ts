
import 'server-only'

import { requireRedaContext } from '@/lib/reda-scope'
import { createAdminClient } from '@/lib/supabase/admin'

function normalizeOne<T>(
  value: T | T[] | null | undefined
): T | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

export async function getCustomerProfileData(customerId: string) {
  if (!customerId) {
    throw new Error('CUSTOMER_ID_REQUIRED')
  }

  // التحقق من المستخدم والمتجر الحالي أولاً.
  const context = await requireRedaContext()
  const { storeId } = context
  const role = context.membership.role

  // التحقق من عضوية العميل داخل المتجر من خلال RPC المحمية.
  const { data: customerList, error: customerListError } =
    await context.supabase.rpc('dokkan_list_customers', {
      p_store_id: storeId,
      p_search: null,
    })

  if (customerListError) {
    console.error(
      '[Customer Profile] Customer access check failed:',
      customerListError
    )
    throw new Error('تعذر التحقق من بيانات العميل')
  }

  const customer = (customerList ?? []).find(
    (item: { id: string }) => item.id === customerId
  )

  if (!customer) {
    throw new Error('CUSTOMER_NOT_FOUND_OR_ACCESS_DENIED')
  }

  // تحديد الفروع المسموح للمستخدم برؤية فواتيرها.
  let allowedBranchIds: string[] | null = null

  if (role !== 'owner' && role !== 'admin') {
    const { data: assignments, error: assignmentsError } =
      await context.supabase
        .from('dokkan_member_branches')
        .select('branch_id')
        .eq('store_id', storeId)
        .eq('member_id', context.membership.id)

    if (assignmentsError) {
      console.error(
        '[Customer Profile] Branch assignments failed:',
        assignmentsError
      )
      throw new Error('تعذر التحقق من صلاحيات الفروع')
    }

    allowedBranchIds = Array.from(
      new Set((assignments ?? []).map((item) => item.branch_id))
    )

    if (allowedBranchIds.length === 0) {
      return {
        customer,
        sales: [],
        returns: [],
        summary: {
          invoiceCount: 0,
          purchaseTotal: 0,
          returnCount: 0,
          refundedTotal: 0,
        },
      }
    }
  }

  const admin = createAdminClient()

  // تحميل فواتير هذا العميل داخل المتجر الحالي فقط.
  let salesQuery = admin
    .from('dokkan_sales')
    .select(`
      id,
      store_id,
      branch_id,
      subtotal,
      discount,
      tax_enabled,
      tax_rate,
      tax_amount,
      total,
      amount_paid,
      remaining,
      payment_method,
      status,
      notes,
      created_at,
      dokkan_branches(name),
      dokkan_sale_items(
        id,
        product_variant_id,
        quantity,
        unit_price,
        discount,
        dokkan_product_variants(
          sku,
          size,
          color,
          dokkan_products(name)
        )
      )
    `)
    .eq('store_id', storeId)
    .eq('customer_id', customerId)
    .order('created_at', { ascending: false })
    .limit(1000)

  if (allowedBranchIds) {
    salesQuery = salesQuery.in('branch_id', allowedBranchIds)
  }

  const { data: salesData, error: salesError } = await salesQuery

  if (salesError) {
    console.error(
      '[Customer Profile] Sales query failed:',
      salesError
    )
    throw new Error('تعذر تحميل فواتير العميل')
  }

  const sales = (salesData ?? []).map((sale) => {
    const branch = normalizeOne(sale.dokkan_branches)

    const items = (sale.dokkan_sale_items ?? []).map((item) => {
      const variant = normalizeOne(item.dokkan_product_variants)

      const product = variant
        ? normalizeOne(variant.dokkan_products)
        : null

      return {
        ...item,
        dokkan_product_variants: variant
          ? {
              ...variant,
              dokkan_products: product,
            }
          : null,
      }
    })

    return {
      ...sale,
      dokkan_branches: branch,
      dokkan_sale_items: items,
    }
  })

  // المرتجعات تُحمّل من الفواتير المسموح للمستخدم برؤيتها فقط.
  const saleIds = sales.map((sale) => sale.id)

  let returns: Array<Record<string, unknown>> = []

  if (saleIds.length > 0) {
    const { data: returnsData, error: returnsError } = await admin
      .from('dokkan_sale_returns')
      .select(`
        id,
        sale_id,
        branch_id,
        return_type,
        refund_amount,
        applied_to_balance,
        refund_method,
        exchange_difference,
        exchange_payment_method,
        exchange_difference_direction,
        notes,
        created_at,
        dokkan_sale_return_items(
          product_variant_id,
          quantity,
          amount,
          item_condition,
          dokkan_product_variants(
            sku,
            size,
            color,
            dokkan_products(name)
          )
        ),
        dokkan_sale_return_exchange_items(
          id,
          product_variant_id,
          quantity,
          unit_price,
          amount,
          dokkan_product_variants(
            sku,
            size,
            color,
            dokkan_products(name)
          )
        )
      `)
      .eq('store_id', storeId)
      .in('sale_id', saleIds)
      .order('created_at', { ascending: false })
      .limit(1000)

    if (returnsError) {
      console.error(
        '[Customer Profile] Returns query failed:',
        returnsError
      )
      throw new Error('تعذر تحميل مرتجعات العميل')
    }

    returns = (returnsData ?? []).map((record) => {
      const returnItems = (
        record.dokkan_sale_return_items ?? []
      ).map((item) => {
        const variant = normalizeOne(
          item.dokkan_product_variants
        )

        const product = variant
          ? normalizeOne(variant.dokkan_products)
          : null

        return {
          ...item,
          dokkan_product_variants: variant
            ? {
                ...variant,
                dokkan_products: product,
              }
            : null,
        }
      })

      const exchangeItems = (
        record.dokkan_sale_return_exchange_items ?? []
      ).map((item) => {
        const variant = normalizeOne(
          item.dokkan_product_variants
        )

        const product = variant
          ? normalizeOne(variant.dokkan_products)
          : null

        return {
          ...item,
          dokkan_product_variants: variant
            ? {
                ...variant,
                dokkan_products: product,
              }
            : null,
        }
      })

      return {
        ...record,
        dokkan_sale_return_items: returnItems,
        dokkan_sale_return_exchange_items: exchangeItems,
      }
    })
  }

  const purchaseTotal = sales.reduce(
    (sum, sale) => sum + Number(sale.total ?? 0),
    0
  )

  const refundedTotal = returns.reduce(
    (sum, record) =>
      sum + Number(record.refund_amount ?? 0),
    0
  )

  return {
    customer,
    sales,
    returns,
    summary: {
      invoiceCount: sales.length,
      purchaseTotal,
      returnCount: returns.length,
      refundedTotal,
    },
  }
}
