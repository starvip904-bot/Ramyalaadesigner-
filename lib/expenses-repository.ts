
import 'server-only'

import {
  getAccessibleBranchIds,
  requireRedaContext,
} from '@/lib/reda-scope'
import { STORE_FINANCIAL_ROLES } from '@/lib/reda-scope-guards'

const PAGE_SIZE = 1000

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

export async function getExpensesPageData() {
  const context = await requireRedaContext([
    ...STORE_FINANCIAL_ROLES,
  ])
  const storeId = context.storeId
  const accessibleBranchIds = await getAccessibleBranchIds(context)

  if (accessibleBranchIds?.length === 0) {
    return { storeId, branches: [], expenses: [] }
  }

  const [expenses, branches] = await Promise.all([
    fetchAllPages((from, to) => {
      let query = context.supabase
        .from('dokkan_expenses')
        .select(`
          id,
          store_id,
          branch_id,
          title,
          category,
          amount,
          notes,
          created_by,
          created_at
        `)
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
      let query = context.supabase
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
  ]).catch((error) => {
    console.error('[Expenses] Load failed:', error)
    throw new Error('تعذر تحميل بيانات المصروفات والفروع')
  })

  const branchNames = new Map(
    branches.map((branch) => [branch.id, branch.name])
  )

  const mappedExpenses = expenses.map((expense) => ({
    ...expense,
    branchName:
      branchNames.get(expense.branch_id) ?? 'فرع غير معروف',
    amount: Number(expense.amount),
  }))

  return {
    storeId,
    branches: branches
      .filter((branch) => branch.status === 'active')
      .map((branch) => ({
        id: branch.id,
        name: branch.name,
      })),
    expenses: mappedExpenses,
  }
}
