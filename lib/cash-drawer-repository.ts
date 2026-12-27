import 'server-only'

import { requireRedaContext, requireRedaBranch } from '@/lib/reda-scope'

const CAIRO_TIMEZONE = 'Africa/Cairo'

export type CashDayRecord = {
  id: string
  store_id: string
  branch_id: string
  business_date: string
  timezone_name: string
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
  status: 'open' | 'closed'
  opened_by: string | null
  opened_at: string
  closed_by: string | null
  closed_at: string | null
}

export type CashDrawerBranch = {
  id: string
  name: string
}

export type CashDrawerSnapshot = {
  businessDate: string
  cashDay: CashDayRecord | null
  previousCashDay: CashDayRecord | null
  requiresOpeningBalance: boolean
  previousDayStatus: 'open' | 'closed' | null
}

function getDatePart(
  parts: Intl.DateTimeFormatPart[],
  type: string
) {
  return parts.find((part) => part.type === type)?.value ?? ''
}

export function getCairoBusinessDate(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: CAIRO_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())

  const year = getDatePart(parts, 'year')
  const month = getDatePart(parts, 'month')
  const day = getDatePart(parts, 'day')

  return `${year}-${month}-${day}`
}

function getTimeZoneOffset(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)

  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value])
  )

  const representedAsUtc = Date.UTC(
    Number(values.year),
    Number(values.month) - 1,
    Number(values.day),
    Number(values.hour),
    Number(values.minute),
    Number(values.second)
  )

  return representedAsUtc - date.getTime()
}

function zonedMidnightIso(
  dateValue: string,
  timeZone: string
) {
  const [year, month, day] = dateValue.split('-').map(Number)
  const targetUtc = Date.UTC(year, month - 1, day, 0, 0, 0)

  let timestamp = targetUtc

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const offset = getTimeZoneOffset(
      new Date(timestamp),
      timeZone
    )
    timestamp = targetUtc - offset
  }

  return new Date(timestamp).toISOString()
}

function getNextDate(dateValue: string) {
  const [year, month, day] = dateValue.split('-').map(Number)
  const next = new Date(Date.UTC(year, month - 1, day + 1))

  return [
    next.getUTCFullYear(),
    String(next.getUTCMonth() + 1).padStart(2, '0'),
    String(next.getUTCDate()).padStart(2, '0'),
  ].join('-')
}

function getBusinessDayRange(
  businessDate: string,
  timeZone: string
) {
  return {
    start: zonedMidnightIso(businessDate, timeZone),
    end: zonedMidnightIso(
      getNextDate(businessDate),
      timeZone
    ),
  }
}

function sumAmounts(
  rows: Array<{ amount: number | string | null }>
) {
  const total = rows.reduce(
    (sum, row) => sum + Number(row.amount ?? 0),
    0
  )

  return Math.round((total + Number.EPSILON) * 100) / 100
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

async function getAccessibleBranches(
  context: Awaited<ReturnType<typeof requireRedaContext>>
): Promise<CashDrawerBranch[]> {
  const { data, error } = await context.supabase
    .from('dokkan_branches')
    .select('id, name, status')
    .eq('store_id', context.storeId)
    .eq('status', 'active')
    .order('name', { ascending: true })

  if (error) {
    console.error('[CashDrawer] Branch lookup failed:', error)
    throw new Error('CASH_DRAWER_BRANCHES_LOAD_FAILED')
  }

  const branches = data ?? []

  if (
    context.membership.role === 'owner' ||
    context.membership.role === 'admin'
  ) {
    return branches.map((branch) => ({
      id: branch.id,
      name: branch.name,
    }))
  }

  const { data: assignments, error: assignmentError } =
    await context.supabase
      .from('dokkan_member_branches')
      .select('branch_id')
      .eq('store_id', context.storeId)
      .eq('member_id', context.membership.id)

  if (assignmentError) {
    console.error(
      '[CashDrawer] Branch assignments lookup failed:',
      assignmentError
    )
    throw new Error('CASH_DRAWER_BRANCHES_LOAD_FAILED')
  }

  const assignedIds = new Set(
    (assignments ?? []).map((item) => item.branch_id)
  )

  return branches
    .filter((branch) => assignedIds.has(branch.id))
    .map((branch) => ({
      id: branch.id,
      name: branch.name,
    }))
}

async function getLiveCashMovements(args: {
  context: Awaited<ReturnType<typeof requireRedaContext>>
  branchId: string
  businessDate: string
  timeZone: string
}) {
  const { context, branchId, businessDate, timeZone } = args
  const range = getBusinessDayRange(businessDate, timeZone)

  const [
    salesResult,
    returnsResult,
    collectedResult,
    refundedResult,
    expensesResult,
    supplierPaymentsResult,
  ] = await Promise.all([
    context.supabase
      .from('dokkan_sales')
      .select('total')
      .eq('store_id', context.storeId)
      .eq('branch_id', branchId)
      .eq('payment_method', 'cash')
      .in('status', [
        'completed',
        'returned',
        'partially_returned',
      ])
      .gte('created_at', range.start)
      .lt('created_at', range.end),

    context.supabase
      .from('dokkan_sale_returns')
      .select('refund_amount')
      .eq('store_id', context.storeId)
      .eq('branch_id', branchId)
      .eq('return_type', 'refund')
      .eq('refund_method', 'cash')
      .gte('created_at', range.start)
      .lt('created_at', range.end),

    context.supabase
      .from('dokkan_sale_exchange_settlements')
      .select('amount')
      .eq('store_id', context.storeId)
      .eq('branch_id', branchId)
      .eq('settlement_type', 'collected')
      .eq('payment_method', 'cash')
      .gte('created_at', range.start)
      .lt('created_at', range.end),

    context.supabase
      .from('dokkan_sale_exchange_settlements')
      .select('amount')
      .eq('store_id', context.storeId)
      .eq('branch_id', branchId)
      .eq('settlement_type', 'refunded')
      .eq('payment_method', 'cash')
      .gte('created_at', range.start)
      .lt('created_at', range.end),

    context.supabase
      .from('dokkan_expenses')
      .select('amount')
      .eq('store_id', context.storeId)
      .eq('branch_id', branchId)
      .eq('payment_method', 'cash')
      .gte('created_at', range.start)
      .lt('created_at', range.end),

    context.supabase
      .from('dokkan_supplier_payments')
      .select('purchase_id, amount')
      .eq('store_id', context.storeId)
      .eq('payment_method', 'cash')
      .gte('created_at', range.start)
      .lt('created_at', range.end),
  ])

  const queryErrors = [
    salesResult.error,
    returnsResult.error,
    collectedResult.error,
    refundedResult.error,
    expensesResult.error,
    supplierPaymentsResult.error,
  ].filter(Boolean)

  if (queryErrors.length > 0) {
    console.error(
      '[CashDrawer] Live movement lookup failed:',
      queryErrors
    )
    throw new Error('CASH_DRAWER_MOVEMENTS_LOAD_FAILED')
  }

  const supplierPayments = supplierPaymentsResult.data ?? []
  const purchaseIds = [
    ...new Set(
      supplierPayments
        .map((payment) => payment.purchase_id)
        .filter((id): id is string => Boolean(id))
    ),
  ]

  let branchPurchaseIds = new Set<string>()

  if (purchaseIds.length > 0) {
    const { data: purchases, error: purchasesError } =
      await context.supabase
        .from('dokkan_purchases')
        .select('id')
        .eq('store_id', context.storeId)
        .eq('branch_id', branchId)
        .in('id', purchaseIds)

    if (purchasesError) {
      console.error(
        '[CashDrawer] Supplier purchase lookup failed:',
        purchasesError
      )
      throw new Error('CASH_DRAWER_MOVEMENTS_LOAD_FAILED')
    }

    branchPurchaseIds = new Set(
      (purchases ?? []).map((purchase) => purchase.id)
    )
  }

  const supplierCashTotal = sumAmounts(
    supplierPayments
      .filter((payment) =>
        branchPurchaseIds.has(payment.purchase_id)
      )
      .map((payment) => ({ amount: payment.amount }))
  )

  return {
    cash_sales: sumAmounts(
      (salesResult.data ?? []).map((row) => ({
        amount: row.total,
      }))
    ),
    cash_returns: sumAmounts(
      (returnsResult.data ?? []).map((row) => ({
        amount: row.refund_amount,
      }))
    ),
    exchange_collected: sumAmounts(
      (collectedResult.data ?? []).map((row) => ({
        amount: row.amount,
      }))
    ),
    exchange_refunded: sumAmounts(
      (refundedResult.data ?? []).map((row) => ({
        amount: row.amount,
      }))
    ),
    supplier_payments: supplierCashTotal,
    cash_expenses: sumAmounts(
      (expensesResult.data ?? []).map((row) => ({
        amount: row.amount,
      }))
    ),
  }
}

async function refreshOpenCashDay(
  context: Awaited<ReturnType<typeof requireRedaContext>>,
  cashDay: CashDayRecord,
  branchId: string
): Promise<CashDayRecord> {
  if (cashDay.status !== 'open') {
    return cashDay
  }

  const timeZone = cashDay.timezone_name || CAIRO_TIMEZONE

  const movements = await getLiveCashMovements({
    context,
    branchId,
    businessDate: cashDay.business_date,
    timeZone,
  })

  const openingBalance = Number(cashDay.opening_balance ?? 0)

  const expectedBalance = roundMoney(
    openingBalance +
      movements.cash_sales +
      movements.exchange_collected -
      movements.cash_returns -
      movements.exchange_refunded -
      movements.supplier_payments -
      movements.cash_expenses
  )

  return {
    ...cashDay,
    ...movements,
    expected_balance: expectedBalance,
  }
}

export async function getCashDrawerSnapshotData(
  branchId: string
): Promise<CashDrawerSnapshot> {
  const context = await requireRedaContext(['owner', 'manager'])

  await requireRedaBranch(branchId)

  const businessDate = getCairoBusinessDate()

  const cashDayColumns = `
    id,
    store_id,
    branch_id,
    business_date,
    timezone_name,
    opening_balance,
    cash_sales,
    cash_returns,
    exchange_collected,
    exchange_refunded,
    supplier_payments,
    cash_expenses,
    expected_balance,
    actual_balance,
    difference,
    status,
    opened_by,
    opened_at,
    closed_by,
    closed_at
  `

  const { data: currentDay, error: currentError } =
    await context.supabase
      .from('dokkan_cash_closings')
      .select(cashDayColumns)
      .eq('store_id', context.storeId)
      .eq('branch_id', branchId)
      .eq('business_date', businessDate)
      .maybeSingle()

  if (currentError) {
    console.error(
      '[CashDrawer] Current day lookup failed:',
      currentError
    )
    throw new Error('CASH_DRAWER_LOAD_FAILED')
  }

  const { data: previousDay, error: previousError } =
    await context.supabase
      .from('dokkan_cash_closings')
      .select(cashDayColumns)
      .eq('store_id', context.storeId)
      .eq('branch_id', branchId)
      .lt('business_date', businessDate)
      .order('business_date', { ascending: false })
      .limit(1)
      .maybeSingle()

  if (previousError) {
    console.error(
      '[CashDrawer] Previous day lookup failed:',
      previousError
    )
    throw new Error('CASH_DRAWER_LOAD_FAILED')
  }

  let cashDay: CashDayRecord | null = currentDay
    ? (currentDay as CashDayRecord)
    : null

  let previousCashDay: CashDayRecord | null = previousDay
    ? (previousDay as CashDayRecord)
    : null

  if (cashDay?.status === 'open') {
    cashDay = await refreshOpenCashDay(
      context,
      cashDay,
      branchId
    )
  }

  if (previousCashDay?.status === 'open') {
    previousCashDay = await refreshOpenCashDay(
      context,
      previousCashDay,
      branchId
    )
  } else {
    previousCashDay = null
  }

  return {
    businessDate,
    cashDay,
    previousCashDay,
    requiresOpeningBalance: !previousDay,
    previousDayStatus: previousDay?.status ?? null,
  }
}

export async function getCashDrawerPageData() {
  const context = await requireRedaContext(['owner', 'manager'])
  const branches = await getAccessibleBranches(context)

  const initialBranchId = branches[0]?.id ?? null

  const initialSnapshot = initialBranchId
    ? await getCashDrawerSnapshotData(initialBranchId)
    : null

  return {
    branches,
    initialBranchId,
    initialSnapshot,
  }
}