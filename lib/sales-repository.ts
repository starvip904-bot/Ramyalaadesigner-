import 'server-only'

import { requireRedaContext } from '@/lib/reda-scope'
import { createAdminClient } from '@/lib/supabase/admin'

const DEFAULT_PAGE_SIZE = 20
const MAX_PAGE_SIZE = 100

export type SalesPageFilters = {
  page?: number
  pageSize?: number
  branchId?: string
  status?: string
  paymentMethod?: string
  fromAt?: string
  toAt?: string
  search?: string
}

type SalesSummary = {
  totalSales: number
  totalPaid: number
  totalRemaining: number
  totalDiscount: number
  totalTax: number
}

function emptySalesSummary(): SalesSummary {
  return {
    totalSales: 0,
    totalPaid: 0,
    totalRemaining: 0,
    totalDiscount: 0,
    totalTax: 0,
  }
}

function normalizeOne<T>(
  value: T | T[] | null | undefined
): T | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

function safePositiveInteger(
  value: number | undefined,
  fallback: number,
  maximum: number
) {
  const number = Number(value)

  if (!Number.isFinite(number) || number < 1) {
    return fallback
  }

  return Math.min(Math.floor(number), maximum)
}

function validDate(value: string | undefined): string | null {
  if (!value) return null

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    throw new Error('تاريخ فلترة غير صحيح')
  }

  return date.toISOString()
}

function escapeSearch(value: string) {
  return value
    .trim()
    .replace(/[%,()]/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 100)
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

/**
 * يستخرج الجزء السداسي من رقم الفاتورة الظاهر:
 * INV-12AB أو INV-12AB34CD
 *
 * نحتاج 4 أحرف على الأقل لتجنب البحث الواسع جدًا.
 */
function getInvoicePrefix(value: string): string | null {
  const match = value.match(/^INV-([0-9A-F]{4,8})$/i)

  return match ? match[1].toLowerCase() : null
}

/**
 * يبحث عن الفواتير التي يبدأ UUID الخاص بها
 * بنفس أول 4 إلى 8 أحرف الظاهرة في رقم الفاتورة.
 */
async function findInvoiceIds(
  admin: ReturnType<typeof createAdminClient>,
  storeId: string,
  prefix: string
): Promise<string[]> {
  const lowerPrefix = prefix.padEnd(8, '0')
  const upperPrefix = prefix.padEnd(8, 'f')

  const lowerBound =
    `${lowerPrefix}-0000-0000-0000-000000000000`

  const upperBound =
    `${upperPrefix}-ffff-ffff-ffff-ffffffffffff`

  const { data, error } = await admin
    .from('dokkan_sales')
    .select('id')
    .eq('store_id', storeId)
    .gte('id', lowerBound)
    .lte('id', upperBound)
    .limit(1000)

  if (error) {
    console.error('[Sales] Invoice number search failed:', error)
    throw new Error('تعذر البحث برقم الفاتورة')
  }

  return (data ?? []).map((sale) => sale.id)
}

export async function getSalesPageData(
  filters: SalesPageFilters = {}
) {
  const context = await requireRedaContext([
    'owner',
    'admin',
    'manager',
    'cashier',
  ])

  const { storeId } = context
  const role = context.membership.role
  const admin = createAdminClient()

  const page = safePositiveInteger(filters.page, 1, 1000000)

  const pageSize = safePositiveInteger(
    filters.pageSize,
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE
  )

  const fromAt = validDate(filters.fromAt)
  const toAt = validDate(filters.toAt)

  if (fromAt && toAt && new Date(fromAt) >= new Date(toAt)) {
    throw new Error('نطاق التاريخ غير صحيح')
  }

  let allowedBranchIds: string[] | null = null

  if (role !== 'owner' && role !== 'admin') {
    const { data: assignments, error } = await context.supabase
      .from('dokkan_member_branches')
      .select('branch_id')
      .eq('store_id', storeId)
      .eq('member_id', context.membership.id)

    if (error) {
      console.error('[Sales] Branch access lookup failed:', error)
      throw new Error('تعذر التحقق من صلاحيات الفروع')
    }

    allowedBranchIds = Array.from(
      new Set((assignments ?? []).map((item) => item.branch_id))
    )

    if (allowedBranchIds.length === 0) {
      return {
        sales: [],
        totalCount: 0,
        page,
        pageSize,
        totalPages: 0,
        branches: [],
        summary: emptySalesSummary(),
      }
    }
  }

  let branchesQuery = admin
    .from('dokkan_branches')
    .select('id, name')
    .eq('store_id', storeId)
    .order('name', { ascending: true })

  if (allowedBranchIds) {
    branchesQuery = branchesQuery.in('id', allowedBranchIds)
  }

  const { data: branchRows, error: branchesError } =
    await branchesQuery

  if (branchesError) {
    console.error('[Sales] Branches query failed:', branchesError)
    throw new Error('تعذر تحميل قائمة الفروع')
  }

  const branches = branchRows ?? []

  if (
    filters.branchId &&
    allowedBranchIds &&
    !allowedBranchIds.includes(filters.branchId)
  ) {
    return {
      sales: [],
      totalCount: 0,
      page,
      pageSize,
      totalPages: 0,
      branches,
      summary: emptySalesSummary(),
    }
  }

  const search = escapeSearch(filters.search ?? '')

  let customerIds: string[] = []
  let invoiceIds: string[] = []

  if (search) {
    if (isUuid(search)) {
      invoiceIds = [search]
    } else {
      // البحث باسم العميل أو رقم الهاتف.
      const { data: customers, error: customersError } = await admin
        .from('dokkan_customers')
        .select('id')
        .eq('store_id', storeId)
        .or(`name.ilike.%${search}%,phone.ilike.%${search}%`)
        .limit(500)

      if (customersError) {
        console.error('[Sales] Customer search failed:', customersError)
        throw new Error('تعذر البحث في بيانات العملاء')
      }

      customerIds = (customers ?? []).map(
        (customer) => customer.id
      )

      // البحث برقم الفاتورة الظاهر INV-XXXXXXXX.
      const invoicePrefix = getInvoicePrefix(search)

      if (invoicePrefix) {
        invoiceIds = await findInvoiceIds(
          admin,
          storeId,
          invoicePrefix
        )
      }

      // لا توجد نتائج لا في العملاء ولا في أرقام الفواتير.
      if (!customerIds.length && !invoiceIds.length) {
        return {
          sales: [],
          totalCount: 0,
          page,
          pageSize,
          totalPages: 0,
          branches,
          summary: emptySalesSummary(),
        }
      }
    }
  }

  /**
   * تطبيق نفس شروط البحث والفلاتر على استعلام صفحة الفواتير
   * واستعلام الإجماليات؛ لضمان تطابق الأرقام مع النتائج المعروضة.
   */
  const applySalesFilters = (query: any) => {
    query = query.eq('store_id', storeId)

    if (allowedBranchIds) {
      query = query.in('branch_id', allowedBranchIds)
    }

    if (filters.branchId) {
      query = query.eq('branch_id', filters.branchId)
    }

    if (filters.status) {
      query = query.eq('status', filters.status)
    }

    if (filters.paymentMethod) {
      query = query.eq('payment_method', filters.paymentMethod)
    }

    if (fromAt) {
      query = query.gte('created_at', fromAt)
    }

    if (toAt) {
      query = query.lt('created_at', toAt)
    }

    if (search) {
      if (isUuid(search)) {
        query = query.eq('id', search)
      } else {
        const conditions: string[] = []

        if (customerIds.length) {
          conditions.push(
            `customer_id.in.(${customerIds.join(',')})`
          )
        }

        if (invoiceIds.length) {
          conditions.push(
            `id.in.(${invoiceIds.join(',')})`
          )
        }

        query = query.or(conditions.join(','))
      }
    }

    return query
  }

  // استعلام بيانات الصفحة الحالية فقط.
  let query = admin
    .from('dokkan_sales')
    .select(
      `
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
        dokkan_customers(name, phone),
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
      `,
      { count: 'exact' }
    )
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })

  query = applySalesFilters(query)

  const offset = (page - 1) * pageSize

  const { data, error, count } = await query.range(
    offset,
    offset + pageSize - 1
  )

  if (error) {
    console.error('[Sales] Sales page query failed:', error)
    throw new Error('تعذر تحميل فواتير المبيعات')
  }

  const sales = (data ?? []).map((sale: any) => {
    const branch = normalizeOne(sale.dokkan_branches)
    const customer = normalizeOne(sale.dokkan_customers)

    const items = (sale.dokkan_sale_items ?? []).map((item: any) => {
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
      dokkan_customers: customer,
      dokkan_sale_items: items,
    }
  })

  const totalCount = count ?? 0

  /**
   * حساب الإجماليات لكل الفواتير المطابقة للفلاتر،
   * وليس لفواتير الصفحة الحالية فقط.
   *
   * يتم جلب البيانات على دفعات حتى لا نتجاوز حد
   * الصفوف الذي يعيده Supabase في الطلب الواحد.
   */
  const summary = emptySalesSummary()
  const summaryBatchSize = 1000

  const buildSummaryQuery = (withCount: boolean) => {
    let summaryQuery = admin
      .from('dokkan_sales')
      .select(
        'id, total, amount_paid, remaining, discount, tax_amount',
        withCount ? { count: 'exact' } : undefined
      )
      .order('id', { ascending: true })

    summaryQuery = applySalesFilters(summaryQuery)

    return summaryQuery
  }

  let summaryOffset = 0
  let summaryRowsCount = 0
  let summaryHasMore = true
  let includeSummaryCount = true

  while (summaryHasMore) {
    const summaryQuery = buildSummaryQuery(includeSummaryCount)

    const {
      data: summaryRows,
      error: summaryError,
      count: summaryCount,
    } = await summaryQuery.range(
      summaryOffset,
      summaryOffset + summaryBatchSize - 1
    )

    if (summaryError) {
      console.error(
        '[Sales] Summary calculation failed:',
        summaryError
      )
      throw new Error('تعذر حساب إجماليات المبيعات')
    }

    const rows = summaryRows ?? []

    if (includeSummaryCount) {
      summaryRowsCount = summaryCount ?? 0
      includeSummaryCount = false
    }

    for (const sale of rows) {
      summary.totalSales += Number(sale.total || 0)
      summary.totalPaid += Number(sale.amount_paid || 0)
      summary.totalRemaining += Number(sale.remaining || 0)
      summary.totalDiscount += Number(sale.discount || 0)
      summary.totalTax += Number(sale.tax_amount || 0)
    }

    summaryOffset += rows.length

    summaryHasMore =
      rows.length === summaryBatchSize &&
      summaryOffset < summaryRowsCount
  }

  return {
    sales,
    totalCount,
    page,
    pageSize,
    totalPages: Math.ceil(totalCount / pageSize),
    branches,
    summary,
  }
}