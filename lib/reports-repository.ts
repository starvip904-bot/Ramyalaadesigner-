
import 'server-only'

import {
  getAccessibleBranchIds,
  requireRedaContext,
} from '@/lib/reda-scope'
import { STORE_FINANCIAL_ROLES } from '@/lib/reda-scope-guards'

const PAGE_SIZE = 1000
const ID_BATCH_SIZE = 200

async function fetchAllPages<T>(
  loadPage: (
    from: number,
    to: number
  ) => PromiseLike<{
    data: T[] | null
    error: { message: string } | null
  }>
): Promise<T[]> {
  const rows: T[] = []
  let offset = 0

  while (true) {
    const { data, error } = await loadPage(
      offset,
      offset + PAGE_SIZE - 1
    )

    if (error) {
      throw error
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

function splitIntoBatches<T>(
  values: T[],
  batchSize: number
): T[][] {
  const batches: T[][] = []

  for (let index = 0; index < values.length; index += batchSize) {
    batches.push(values.slice(index, index + batchSize))
  }

  return batches
}

export async function getReportsPageData() {
  const context = await requireRedaContext([
    ...STORE_FINANCIAL_ROLES,
  ])
  const supabase = context.supabase
  const storeId = context.storeId
  const accessibleBranchIds = await getAccessibleBranchIds(context)

  if (accessibleBranchIds?.length === 0) {
    return {
      branches: [],
      sales: [],
      saleItems: [],
      returns: [],
      returnItems: [],
      expenses: [],
    }
  }

  const [branches, sales, returns, expenses] =
    await Promise.all([
      fetchAllPages((from, to) => {
        let query = supabase
          .from('dokkan_branches')
          .select('id, name, status')
          .eq('store_id', storeId)

        if (accessibleBranchIds !== null) {
          query = query.in('id', accessibleBranchIds)
        }

        return query
          .order('name', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to)
      }),

      fetchAllPages((from, to) => {
        let query = supabase
          .from('dokkan_sales')
          .select(
            'id, branch_id, subtotal, discount, total, status, created_at'
          )
          .eq('store_id', storeId)

        if (accessibleBranchIds !== null) {
          query = query.in('branch_id', accessibleBranchIds)
        }

        return query
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to)
      }),

      fetchAllPages((from, to) => {
        let query = supabase
          .from('dokkan_sale_returns')
          .select(
            'id, sale_id, branch_id, return_type, refund_amount, applied_to_balance, exchange_difference, exchange_difference_direction, created_at'
          )
          .eq('store_id', storeId)

        if (accessibleBranchIds !== null) {
          query = query.in('branch_id', accessibleBranchIds)
        }

        return query
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to)
      }),

      fetchAllPages((from, to) => {
        let query = supabase
          .from('dokkan_expenses')
          .select(
            'id, branch_id, title, category, amount, created_at'
          )
          .eq('store_id', storeId)

        if (accessibleBranchIds !== null) {
          query = query.in('branch_id', accessibleBranchIds)
        }

        return query
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to)
      }),
    ]).catch((error) => {
      console.error('[Reports] Failed to load report records:', error)
      throw new Error('تعذر تحميل بيانات التقارير')
    })

  const safeSales = sales ?? []
  const safeReturns = returns ?? []

  const saleIds = Array.from(
    new Set([
      ...safeSales.map((sale) => sale.id),
      ...safeReturns.map((item) => item.sale_id),
    ])
  )

  const returnIds = safeReturns.map((item) => item.id)

  type SaleItemRow = {
    id: string
    sale_id: string
    product_variant_id: string
    quantity: number | string
    unit_price: number | string
    discount: number | string
    unit_cost: number | string | null
  }

  type ReturnItemRow = {
    id: string
    return_id: string
    product_variant_id: string
    quantity: number | string
    amount: number | string
  }

  const saleItems: SaleItemRow[] = []
  const returnItems: ReturnItemRow[] = []

  try {
    for (const batch of splitIntoBatches(saleIds, ID_BATCH_SIZE)) {
      const rows = await fetchAllPages((from, to) =>
        supabase
          .from('dokkan_sale_items')
          .select(
            'id, sale_id, product_variant_id, quantity, unit_price, discount, unit_cost'
          )
          .in('sale_id', batch)
          .order('id', { ascending: true })
          .range(from, to)
      )

      saleItems.push(...rows)
    }

    for (const batch of splitIntoBatches(returnIds, ID_BATCH_SIZE)) {
      const rows = await fetchAllPages((from, to) =>
        supabase
          .from('dokkan_sale_return_items')
          .select(
            'id, return_id, product_variant_id, quantity, amount'
          )
          .in('return_id', batch)
          .order('id', { ascending: true })
          .range(from, to)
      )

      returnItems.push(...rows)
    }
  } catch (error) {
    console.error(
      '[Reports] Failed to load report item records:',
      error
    )

    throw new Error('تعذر تحميل تفاصيل بنود التقارير')
  }

  return {
    branches,
    sales: safeSales,
    saleItems,
    returns: safeReturns,
    returnItems,
    expenses,
  }
}
