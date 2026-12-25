
import 'server-only'

import { requireRedaContext } from '@/lib/reda-scope'
import { createAdminClient } from '@/lib/supabase/admin'

const PAGE_SIZE = 500

export const SALES_PAGE_ROLES = [
  'owner',
  'admin',
  'manager',
  'cashier',
]

function normalizeOne<T>(
  value: T | T[] | null | undefined
): T | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

async function fetchAllSalesPages(
  fetchPage: (
    from: number,
    to: number
  ) => PromiseLike<{
    data: any[] | null
    error: unknown
  }>
): Promise<any[]> {
  const rows: any[] = []
  let offset = 0

  while (true) {
    const { data, error } = await fetchPage(
      offset,
      offset + PAGE_SIZE - 1
    )

    if (error) {
      console.error('[Sales] Paginated query failed:', error)
      throw new Error('تعذر تحميل فواتير المبيعات')
    }

    const page = data ?? []
    rows.push(...page)

    if (page.length < PAGE_SIZE) {
      break
    }

    offset += PAGE_SIZE
  }

  return rows
}

export async function getSalesPageData() {
  // التحقق من الدور قبل استخدام اتصال الخادم الإداري.
  const context = await requireRedaContext(SALES_PAGE_ROLES)

  const { storeId } = context
  const role = context.membership.role

  // المالك والمدير الإداري لهما صلاحية جميع فروع المتجر.
  // باقي الأدوار لا ترى إلا الفروع المسندة إليها صراحةً.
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
        '[Sales] Branch assignments lookup failed:',
        assignmentsError
      )

      throw new Error('تعذر التحقق من الفروع المسموح بها')
    }

    allowedBranchIds = Array.from(
      new Set((assignments ?? []).map((item) => item.branch_id))
    )

    if (allowedBranchIds.length === 0) {
      return {
        sales: [],
      }
    }
  }

  const admin = createAdminClient()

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
    `)
    .eq('store_id', storeId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })

  if (allowedBranchIds) {
    salesQuery = salesQuery.in('branch_id', allowedBranchIds)
  }

  const salesRows = await fetchAllSalesPages((from, to) =>
    salesQuery.range(from, to)
  )

  const sales = salesRows.map((sale) => {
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

  return {
    sales,
  }
}
