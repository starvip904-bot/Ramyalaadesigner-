import 'server-only'

import {
  getAccessibleBranchIds,
  requireRedaContext,
} from '@/lib/reda-scope'
import { canViewStoreFinancials } from '@/lib/reda-scope-guards'
import { calculateReturnRevenueAdjustments } from '@/lib/report-calculations'

function getCairoDateKey(value: string | Date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value))
}

function shiftDateKey(dateKey: string, days: number) {
  const date = new Date(`${dateKey}T00:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function getDateLabel(dateKey: string, includeMonth = false) {
  return new Intl.DateTimeFormat('ar-EG', {
    timeZone: 'UTC',
    ...(includeMonth
      ? { day: 'numeric', month: 'numeric' }
      : { weekday: 'short' }),
  }).format(new Date(`${dateKey}T12:00:00.000Z`))
}

export async function getDashboardData() {
  const context = await requireRedaContext()
  const supabase = context.supabase
  const storeId = context.storeId
  const canViewFinancialData = canViewStoreFinancials(
    context.membership.role
  )
  const accessibleBranchIds = await getAccessibleBranchIds(context)

  const now = new Date()
  const todayKey = getCairoDateKey(now)
  const monthStartKey = `${todayKey.slice(0, 7)}-01`
  const last30StartKey = shiftDateKey(todayKey, -29)

  const queryStartKey =
    monthStartKey < last30StartKey
      ? monthStartKey
      : last30StartKey

  const queryStart = new Date(
    `${shiftDateKey(queryStartKey, -1)}T00:00:00.000Z`
  ).toISOString()

  if (accessibleBranchIds?.length === 0) {
    const emptyPeriod = () => ({
      salesTotal: canViewFinancialData ? 0 : null,
      salesCount: 0,
      expensesTotal: canViewFinancialData ? 0 : null,
      salesByDay: [],
      topProducts: [],
    })

    return {
      displayName:
        context.membership?.display_name ||
        context.user.user_metadata?.display_name ||
        context.user.email ||
        null,
      role: context.membership?.role ?? null,
      storeName: context.storeName,
      inventoryUnits: 0,
      lowStockCount: 0,
      periods: {
        '7': emptyPeriod(),
        '30': emptyPeriod(),
        month: emptyPeriod(),
      },
    }
  }

  let salesQuery = supabase
    .from('dokkan_sales')
    .select(`
      id,
      branch_id,
      total,
      status,
      created_at,
      dokkan_sale_items(
        quantity,
        unit_price,
        discount,
        dokkan_product_variants(
          dokkan_products(name)
        )
      )
    `)
    .eq('store_id', storeId)
    .gte('created_at', queryStart)

  let expenseQuery = supabase
    .from('dokkan_expenses')
    .select('amount, branch_id, created_at')
    .eq('store_id', storeId)
    .gte('created_at', queryStart)

  let returnQuery = supabase
    .from('dokkan_sale_returns')
    .select(`
      sale_id,
      branch_id,
      return_type,
      refund_amount,
      applied_to_balance,
      return_type,
      exchange_difference,
      exchange_difference_direction,
      created_at,

      dokkan_sale_return_items(
        quantity,
        dokkan_product_variants(
          dokkan_products(name)
        )
      )
    `)
    .eq('store_id', storeId)
    .gte('created_at', queryStart)

  let movementQuery = supabase
    .from('dokkan_inventory_movements')
    .select(
      'movement_type, quantity, product_variant_id, branch_id, created_at'
    )
    .eq('store_id', storeId)

  let thresholdQuery = supabase
    .from('dokkan_inventory_alert_thresholds')
    .select('branch_id, product_variant_id, minimum_quantity')
    .eq('store_id', storeId)

  if (accessibleBranchIds !== null) {
    salesQuery = salesQuery.in('branch_id', accessibleBranchIds)
    expenseQuery = expenseQuery.in('branch_id', accessibleBranchIds)
    returnQuery = returnQuery.in('branch_id', accessibleBranchIds)
    movementQuery = movementQuery.in('branch_id', accessibleBranchIds)
    thresholdQuery = thresholdQuery.in('branch_id', accessibleBranchIds)
  }

  const [
    { data: sales, error: salesError },
    { data: expenses, error: expensesError },
    { data: returns, error: returnsError },
    { data: movements, error: movementsError },
    { data: thresholds, error: thresholdsError },
  ] = await Promise.all([
    canViewFinancialData
      ? salesQuery.order('created_at', { ascending: true })
      : Promise.resolve({ data: null, error: null }),
    canViewFinancialData
      ? expenseQuery.order('created_at', { ascending: true })
      : Promise.resolve({ data: null, error: null }),
    canViewFinancialData
      ? returnQuery.order('created_at', { ascending: true })
      : Promise.resolve({ data: null, error: null }),
    movementQuery,
    thresholdQuery,
  ])

  if (
    salesError ||
    expensesError ||
    returnsError ||
    movementsError ||
    thresholdsError
  ) {
    console.error('[Dashboard] Failed to load dashboard data:', {
      salesError,
      expensesError,
      returnsError,
      movementsError,
      thresholdsError,
    })

    throw new Error('Unable to load dashboard data')
  }

  const saleRows = sales ?? []
  const expenseRows = expenses ?? []
  const returnRows = returns ?? []
  const movementRows = movements ?? []

  const thresholdByInventoryKey = new Map(
    (thresholds ?? []).map((item) => [
      `${item.branch_id}:${item.product_variant_id}`,
      Number(item.minimum_quantity),
    ])
  )

  const inventory = new Map<string, number>()

  const positiveMovementTypes = [
    'opening',
    'purchase',
    'return',
    'adjustment',
    'transfer_in',
  ]

  const negativeMovementTypes = [
    'sale',
    'transfer_out',
    'damage',
  ]

  for (const movement of movementRows) {
    const sign = positiveMovementTypes.includes(
      movement.movement_type
    )
      ? 1
      : negativeMovementTypes.includes(movement.movement_type)
        ? -1
        : 0

    const key = `${movement.branch_id}:${movement.product_variant_id}`

    inventory.set(
      key,
      (inventory.get(key) ?? 0) +
        sign * Number(movement.quantity ?? 0)
    )
  }

  const periodStartKeys = {
    '7': shiftDateKey(todayKey, -6),
    '30': last30StartKey,
    month: monthStartKey,
  }

  function buildPeriod(startKey: string) {
    const periodSales = saleRows.filter((sale) => {
      const key = getCairoDateKey(sale.created_at)
      return key >= startKey && key <= todayKey
    })

    const periodExpenses = expenseRows.filter((expense) => {
      const key = getCairoDateKey(expense.created_at)
      return key >= startKey && key <= todayKey
    })

    const periodReturns = returnRows.filter((record) => {
      const key = getCairoDateKey(record.created_at)
      return key >= startKey && key <= todayKey
    })
    const returnAdjustments =
      calculateReturnRevenueAdjustments(periodReturns)

    const periodSaleIds = new Set(
      periodSales.map((sale) => sale.id)
    )

    const returnedByProduct = new Map<
      string,
      { name: string; quantity: number }
    >()

    for (const record of periodReturns) {
      if (!record.sale_id || !periodSaleIds.has(record.sale_id)) {
        continue
      }

      for (const item of record.dokkan_sale_return_items ?? []) {
        const variant = Array.isArray(item.dokkan_product_variants)
          ? item.dokkan_product_variants[0]
          : item.dokkan_product_variants

        const product = Array.isArray(variant?.dokkan_products)
          ? variant.dokkan_products[0]
          : variant?.dokkan_products

        const name = product?.name ?? 'منتج'

        const current = returnedByProduct.get(name) ?? {
          name,
          quantity: 0,
        }

        current.quantity += Number(item.quantity ?? 0)
        returnedByProduct.set(name, current)
      }
    }

    const productUnits = new Map<
      string,
      { name: string; quantity: number; total: number }
    >()

    for (const sale of periodSales) {
      for (const item of sale.dokkan_sale_items ?? []) {
        const variant = Array.isArray(item.dokkan_product_variants)
          ? item.dokkan_product_variants[0]
          : item.dokkan_product_variants

        const product = Array.isArray(variant?.dokkan_products)
          ? variant.dokkan_products[0]
          : variant?.dokkan_products

        const name = product?.name ?? 'منتج'

        const current = productUnits.get(name) ?? {
          name,
          quantity: 0,
          total: 0,
        }

        current.quantity += Number(item.quantity ?? 0)

        current.total +=
          Number(item.quantity ?? 0) *
            Number(item.unit_price ?? 0) -
          Number(item.discount ?? 0)

        productUnits.set(name, current)
      }
    }

    const topProducts: Array<{
      name: string
      quantity: number
      total: number | null
    }> = Array.from(productUnits.values())
      .map((product) => ({
        ...product,
        quantity: Math.max(
          0,
          product.quantity -
            (returnedByProduct.get(product.name)?.quantity ?? 0)
        ),
      }))
      .filter((product) => product.quantity > 0)
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 5)

    const dailySales = new Map<string, number>()
    const dailyReturns = new Map<string, number>()

    for (const sale of periodSales) {
      const key = getCairoDateKey(sale.created_at)

      dailySales.set(
        key,
        (dailySales.get(key) ?? 0) +
          Number(sale.total ?? 0)
      )
    }

    for (const record of periodReturns) {
      const key = getCairoDateKey(record.created_at)

      const { refundsTotal, exchangeNet } =
        calculateReturnRevenueAdjustments([record])
      const returnValue = refundsTotal - exchangeNet

      dailyReturns.set(
        key,
        (dailyReturns.get(key) ?? 0) + returnValue
      )

    }

    const salesByDay = []

    const chartDays =
      Math.round(
        (new Date(`${todayKey}T00:00:00.000Z`).getTime() -
          new Date(`${startKey}T00:00:00.000Z`).getTime()) /
          86400000
      ) + 1

    for (let index = 0; index < chartDays; index++) {
      const key = shiftDateKey(startKey, index)

      const gross = dailySales.get(key) ?? 0
      const returned = dailyReturns.get(key) ?? 0

      salesByDay.push({
        date: key,
        label: getDateLabel(key, chartDays > 7),
        total: gross - returned,
      })
    }

    const grossSales = periodSales.reduce(
      (sum, sale) =>
        sum + Number(sale.total ?? 0),
      0
    )

    const totalReturns =
      returnAdjustments.refundsTotal -
      returnAdjustments.exchangeNet

    return {
      salesTotal: canViewFinancialData
        ? grossSales - totalReturns
        : null,
      salesCount: periodSales.length,
      expensesTotal: canViewFinancialData
        ? periodExpenses.reduce(
            (sum, expense) =>
              sum + Number(expense.amount ?? 0),
            0
          )
        : null,
      salesByDay: canViewFinancialData ? salesByDay : [],
      topProducts: canViewFinancialData
        ? topProducts
        : topProducts.map(({ name, quantity }) => ({
            name,
            quantity,
            total: null,
          })),
    }
  }

  const periods = {
    '7': buildPeriod(periodStartKeys['7']),
    '30': buildPeriod(periodStartKeys['30']),
    month: buildPeriod(periodStartKeys.month),
  }

  const inventoryUnits = Array.from(inventory.values()).reduce(
    (sum, quantity) =>
      sum + Math.max(quantity, 0),
    0
  )

  const lowStockCount = Array.from(inventory.entries()).filter(
    ([key, quantity]) => {
      const threshold = thresholdByInventoryKey.get(key) ?? 5

      return threshold > 0 && quantity < threshold
    }
  ).length

  return {
    displayName:
      context.membership?.display_name ||
      context.user.user_metadata?.display_name ||
      context.user.email ||
      null,

    role: context.membership?.role ?? null,
    storeName: context.storeName,

    inventoryUnits,
    lowStockCount,
    periods,
  }
}
