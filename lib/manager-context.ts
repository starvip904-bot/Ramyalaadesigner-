import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import { requireManagerSession } from '@/lib/manager-session'

export type ManagerBranch = {
  id: string
  name: string
  status: string
}

export type ManagerContext = {
  storeId: string
  storeName: string
  managerEmployeeId: string
  managerName: string
  branches: ManagerBranch[]
  branchIds: string[]
}

/**
 * تحميل سياق المدير المستقل.
 *
 * لا يعتمد على تسجيل دخول المالك.
 * لا يعيد Supabase Admin Client إلى الصفحات أو الإجراءات
 * حتى لا يُستخدم مفتاح الخدمة خارج نطاق التحقق.
 */
export async function requireManagerContext(): Promise<ManagerContext> {
  const session = await requireManagerSession()
  const admin = createAdminClient()

  const [
    storeResult,
    managerResult,
    assignmentsResult,
  ] = await Promise.all([
    admin
      .from('dokkan_stores')
      .select(`
        id,
        name,
        status,
        plan_code,
        free_transition_ends_at
      `)
      .eq('id', session.storeId)
      .maybeSingle(),

    admin
      .from('dokkan_employees')
      .select(`
        id,
        store_id,
        name,
        role,
        status
      `)
      .eq('id', session.managerEmployeeId)
      .eq('store_id', session.storeId)
      .maybeSingle(),

    admin
      .from('dokkan_employee_branches')
      .select('branch_id')
      .eq('employee_id', session.managerEmployeeId)
      .eq('store_id', session.storeId),
  ])

  if (storeResult.error || !storeResult.data) {
    throw new Error('MANAGER_STORE_NOT_FOUND')
  }

  const store = storeResult.data

  if (store.status !== 'active') {
    throw new Error('MANAGER_STORE_NOT_ACTIVE')
  }

  // تطبيق نفس قاعدة انتهاء الفترة الانتقالية المجانية
  // المستخدمة في سياق المتجر الحالي.
  if (
    store.plan_code === 'free' &&
    store.free_transition_ends_at
  ) {
    const transitionEnd = new Date(
      store.free_transition_ends_at
    ).getTime()

    if (
      Number.isFinite(transitionEnd) &&
      transitionEnd <= Date.now()
    ) {
      throw new Error('FREE_TRANSITION_EXPIRED')
    }
  }

  if (managerResult.error || !managerResult.data) {
    throw new Error('MANAGER_EMPLOYEE_NOT_FOUND')
  }

  const manager = managerResult.data

  if (
    manager.role !== 'manager' ||
    manager.status !== 'active' ||
    manager.store_id !== session.storeId
  ) {
    throw new Error('MANAGER_EMPLOYEE_NOT_ACTIVE')
  }

  if (assignmentsResult.error) {
    throw new Error('MANAGER_BRANCH_ASSIGNMENTS_FAILED')
  }

  const assignedBranchIds = [
    ...new Set(
      (assignmentsResult.data ?? [])
        .map((item) => item.branch_id)
        .filter(
          (id): id is string =>
            typeof id === 'string' && id.length > 0
        )
    ),
  ]

  if (assignedBranchIds.length === 0) {
    throw new Error('MANAGER_BRANCH_REQUIRED')
  }

  const branchesResult = await admin
    .from('dokkan_branches')
    .select('id, name, status')
    .eq('store_id', session.storeId)
    .eq('status', 'active')
    .in('id', assignedBranchIds)
    .order('created_at', { ascending: true })

  if (branchesResult.error) {
    throw new Error('MANAGER_BRANCHES_LOAD_FAILED')
  }

  const branches = (branchesResult.data ?? []).map(
    (branch) => ({
      id: branch.id,
      name: branch.name,
      status: branch.status,
    })
  )

  if (branches.length === 0) {
    throw new Error('MANAGER_NO_ACTIVE_BRANCHES')
  }

  return {
    storeId: store.id,
    storeName: store.name,
    managerEmployeeId: manager.id,
    managerName: manager.name,
    branches,
    branchIds: branches.map((branch) => branch.id),
  }
}

/**
 * التأكد أن الفرع ضمن الفروع المسندة للمدير.
 */
export function requireManagerBranch(
  context: ManagerContext,
  branchId: string
): ManagerBranch {
  if (!branchId) {
    throw new Error('BRANCH_ID_REQUIRED')
  }

  const branch = context.branches.find(
    (item) => item.id === branchId
  )

  if (!branch) {
    throw new Error('MANAGER_BRANCH_ACCESS_DENIED')
  }

  return branch
}