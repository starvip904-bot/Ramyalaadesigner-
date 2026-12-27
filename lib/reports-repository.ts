
import 'server-only'

import { requireRedaContext } from '@/lib/reda-scope'

const PAGE_SIZE = 1000
const ID_BATCH_SIZE = 200

type CashClosingReportRow = {
  id: string
  branch_id: string
  business_date: string
  opening_balance: number | string
  cash_sales: number | string
  cash_returns: number | string
  exchange_collected: number | string
  exchange_refunded: number | string
  supplier_payments: number | string
  cash_expenses: number | string
  expected_balance: number | string | null
  actual_balance: number | string | null
  difference: number | string | null
  status: string
  closed_at: string | null
}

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
  const context = await requireRedaContext()
  const supabase = context.supabase
  const storeId = context.storeId

  const [
    branches,
    sales,
    returns,
    expenses,
    cashClosings,
  ] = await Promise.all([
    fetchAllPages((from, to) =>
      supabase
        .from('dokkan_branches')
        .select('id, name, status')
        .eq('store_id', storeId)
        .order('name', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    ),

    fetchAllPages((from, to) =>
      supabase
        .from('dokkan_sales')
        .select(
          'id, branch_id, subtotal, discount, total, status, created_at'
        )
        .eq('store_id', storeId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to)
    ),

    fetchAllPages((from, to) =>
      supabase
        .from('dokkan_sale_returns')
        .select(
          'id, sale_id, branch_id, refund_amount, created_at'
        )
        .eq('store_id', storeId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to)
    ),

    fetchAllPages((from, to) =>
      supabase
        .from('dokkan_expenses')
        .select(
          'id, branch_id, title, category, amount, created_at'
        )
        .eq('store_id', storeId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to)
    ),

    fetchAllPages<CashClosingReportRow>((from, to) =>
      supabase
        .from('dokkan_cash_closings')
        .select(
          [
            'id',
            'branch_id',
            'business_date',
            'opening_balance',
            'cash_sales',
            'cash_returns',
            'exchange_collected',
            'exchange_refunded',
            'supplier_payments',
            'cash_expenses',
            'expected_balance',
            'actual_balance',
            'difference',
            'status',
            'closed_at',
          ].join(', ')
        )
        .eq('store_id', storeId)
        .eq('status', 'closed')
        .order('business_date', { ascending: false })
        .order('branch_id', { ascending: true })
        .range(from, to)
        .returns<CashClosingReportRow[]>()
    ),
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
    cashClosings: cashClosings ?? [],
  }
}
