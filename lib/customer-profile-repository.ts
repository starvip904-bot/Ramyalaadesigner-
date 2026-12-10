import 'server-only'

import { requireRedaContext } from '@/lib/reda-scope'
import { createAdminClient } from '@/lib/supabase/admin'

const PAGE_SIZE = 1000
const RETURN_BATCH_SIZE = 400

function normalizeOne<T>(
  value: T | T[] | null | undefined
): T | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

type CustomerReturnItem = {
  quantity: number | string
  amount?: number | string | null
  item_condition?: string | null
  dokkan_product_variants?: {
    sku?: string | null
    size?: string | null
    color?: string | null
    dokkan_products?: {
      name?: string | null
    } | null
  } | null
}

type CustomerExchangeItem = {
  id: string
  quantity: number | string
  unit_price?: number | string | null
  amount?: number | string | null
  dokkan_product_variants?: {
    sku?: string | null
    size?: string | null
    color?: string | null
    dokkan_products?: {
      name?: string | null
    } | null
  } | null
}

type CustomerReturnRecord = {
  id: string
  sale_id: string
  return_type?: string | null
  refund_amount?: number | string | null
  refund_method?: string | null
  applied_to_balance?: number | string | null
  exchange_difference?: number | string | null
  exchange_payment_method?: string | null
  exchange_difference_direction?: string | null
  notes?: string | null
  created_at: string
  dokkan_sale_return_items: CustomerReturnItem[]
  dokkan_sale_return_exchange_items: CustomerExchangeItem[]
}

type SaleRow = {
  id: string
  store_id: string
  branch_id: string
  subtotal: number | string | null
  discount: number | string | null
  tax_enabled: boolean | null
  tax_rate: number | string | null
  tax_amount: number | string | null
  total: number | string | null
  amount_paid: number | string | null
  remaining: number | string | null
  payment_method: string | null
  status: string | null
  notes: string | null
  created_at: string
  dokkan_branches: unknown
  dokkan_sale_items: Array<{
    id: string
    product_variant_id: string
    quantity: number | string
    unit_price: number | string
    discount: number | string | null
    dokkan_product_variants: unknown
  }>
}

/**
 * المبلغ المسترد فعليًا:
 * - الاسترجاع العادي: refund_amount.
 * - الاستبدال: exchange_difference فقط إذا كان الاتجاه customer_refund.
 * - لا نضيف refund_amount للاستبدال حتى لا نكرر احتساب المبلغ.
 */
function getActualRefundAmount(record: CustomerReturnRecord): number {
  if (record.return_type === 'exchange') {
    if (record.exchange_difference_direction !== 'customer_refund') {
      return 0
    }

    return Math.max(0, Number(record.exchange_difference ?? 0))
  }

  return Math.max(0, Number(record.refund_amount ?? 0))
}

/**
 * تحميل جميع صفحات النتائج بدل الاكتفاء بأول 1000 سجل.
 */
async function loadCustomerSales(
  admin: ReturnType<typeof createAdminClient>,
  storeId: string,
  customerId: string,
  allowedBranchIds: string[] | null
): Promise<SaleRow[]> {
  const allSales: SaleRow[] = []
  let offset = 0

  while (true) {
    let query = admin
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
      .order('id', { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1)

    if (allowedBranchIds) {
      query = query.in('branch_id', allowedBranchIds)
    }

    const { data, error } = await query

    if (error) {
      console.error(
        '[Customer Profile] Sales query failed:',
        error
      )
      throw new Error('تعذر تحميل فواتير العميل')
    }

    const page = (data ?? []) as unknown as SaleRow[]
    allSales.push(...page)

    if (page.length < PAGE_SIZE) {
      break
    }

    offset += PAGE_SIZE
  }

  return allSales
}

/**
 * تحميل جميع المرتجعات على دفعات من أرقام الفواتير،
 * مع تحميل كل صفحات كل دفعة.
 */
async function loadCustomerReturns(
  admin: ReturnType<typeof createAdminClient>,
  storeId: string,
  saleIds: string[]
): Promise<CustomerReturnRecord[]> {
  const allReturns: CustomerReturnRecord[] = []

  for (
    let batchStart = 0;
    batchStart < saleIds.length;
    batchStart += RETURN_BATCH_SIZE
  ) {
    const saleIdBatch = saleIds.slice(
      batchStart,
      batchStart + RETURN_BATCH_SIZE
    )

    let offset = 0

    while (true) {
      const { data, error } = await admin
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
        .in('sale_id', saleIdBatch)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(offset, offset + PAGE_SIZE - 1)

      if (error) {
        console.error(
          '[Customer Profile] Returns query failed:',
          error
        )
        throw new Error('تعذر تحميل مرتجعات العميل')
      }

      const page = (data ?? []) as unknown as CustomerReturnRecord[]
      allReturns.push(...page)

      if (page.length < PAGE_SIZE) {
        break
      }

      offset += PAGE_SIZE
    }
  }

  return allReturns
}

export async function getCustomerProfileData(customerId: string) {
  if (!customerId) {
    throw new Error('CUSTOMER_ID_REQUIRED')
  }

  const context = await requireRedaContext()
  const { storeId } = context
  const role = context.membership.role

  // التحقق من أن العميل تابع للمتجر الحالي.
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

  // جلب البريد الإلكتروني بعد التحقق من ملكية العميل للمتجر.
  const admin = createAdminClient()

  const {
    data: customerDetails,
    error: customerDetailsError,
  } = await admin
    .from('dokkan_customers')
    .select('email')
    .eq('id', customerId)
    .eq('store_id', storeId)
    .maybeSingle()

  if (customerDetailsError) {
    console.error(
      '[Customer Profile] Customer details query failed:',
      customerDetailsError
    )
    throw new Error('تعذر تحميل بيانات العميل')
  }

  const customerProfile = {
    ...customer,
    email: customerDetails?.email ?? null,
  }

  // تحديد الفروع التي يحق للمستخدم الاطلاع على فواتيرها.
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
        customer: customerProfile,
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

  // تحميل جميع فواتير العميل ضمن نطاق المتجر والفروع المسموح بها.
  const salesData = await loadCustomerSales(
    admin,
    storeId,
    customerId,
    allowedBranchIds
  )

  const sales = salesData.map((sale) => {
    const branch = normalizeOne(sale.dokkan_branches)

    const items = (sale.dokkan_sale_items ?? []).map((item) => {
      const variant = normalizeOne(item.dokkan_product_variants)

      const product = variant
        ? normalizeOne(
            (variant as {
              dokkan_products?: unknown
            }).dokkan_products as never
          )
        : null

      return {
        ...item,
        dokkan_product_variants: variant
          ? {
              ...(variant as Record<string, unknown>),
              dokkan_products: product,
            }
          : null,
      }
    })

    return {
      ...sale,
      dokkan_branches: branch as { name?: string | null } | null,
      dokkan_sale_items: items,
    }
  })

  // تحميل المرتجعات المرتبطة بالفواتير الظاهرة فقط.
  const saleIds = sales.map((sale) => sale.id)

  let returns: CustomerReturnRecord[] = []

  if (saleIds.length > 0) {
    const returnsData = await loadCustomerReturns(
      admin,
      storeId,
      saleIds
    )

    returns = returnsData.map((record) => {
      const returnItems = (
        record.dokkan_sale_return_items ?? []
      ).map((item) => {
        const variant = normalizeOne(item.dokkan_product_variants)

        const product = variant
          ? normalizeOne(
              (variant as {
                dokkan_products?: unknown
              }).dokkan_products as never
            )
          : null

        return {
          ...item,
          dokkan_product_variants: variant
            ? {
                ...(variant as Record<string, unknown>),
                dokkan_products: product,
              }
            : null,
        }
      })

      const exchangeItems = (
        record.dokkan_sale_return_exchange_items ?? []
      ).map((item) => {
        const variant = normalizeOne(item.dokkan_product_variants)

        const product = variant
          ? normalizeOne(
              (variant as {
                dokkan_products?: unknown
              }).dokkan_products as never
            )
          : null

        return {
          ...item,
          dokkan_product_variants: variant
            ? {
                ...(variant as Record<string, unknown>),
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

  // إجمالي قيمة الفواتير قبل خصم أي مبالغ مستردة.
  const grossPurchaseTotal = sales.reduce(
    (sum, sale) => sum + Number(sale.total ?? 0),
    0
  )

  // احتساب الاسترداد النقدي الفعلي دون تكرار مبالغ الاستبدال.
  const refundedTotal = returns.reduce(
    (sum, record) => sum + getActualRefundAmount(record),
    0
  )

  // صافي مشتريات العميل بعد خصم المبالغ المستردة فعليًا.
  const purchaseTotal = Math.max(
    0,
    grossPurchaseTotal - refundedTotal
  )

  return {
    customer: customerProfile,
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