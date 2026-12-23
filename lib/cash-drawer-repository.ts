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

  if (context.membership.role === 'owner') {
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

export async function getCashDrawerSnapshotData(
  branchId: string
): Promise<CashDrawerSnapshot> {
  const context = await requireRedaContext(['owner', 'manager'])

  await requireRedaBranch(branchId)

  const businessDate = getCairoBusinessDate()

  const { data: currentDay, error: currentError } =
    await context.supabase
      .from('dokkan_cash_closings')
      .select(`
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
      `)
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
      .select('business_date, status')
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

  return {
    businessDate,
    cashDay: currentDay
      ? (currentDay as CashDayRecord)
      : null,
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