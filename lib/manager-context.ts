import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import { requireManagerSession } from '@/lib/manager-session'

export type ManagerBranch = {
  id: string
  name: string
  status: string
}

export type ManagerPermission = {
  permissionKey: string
  allowed: boolean
  branchScope: 'all_assigned' | 'selected'
  branchIds: string[]
}

export type ManagerContext = {
  storeId: string
  storeName: string
  managerEmployeeId: string
  managerName: string
  branches: ManagerBranch[]
  branchIds: string[]
  permissions: ManagerPermission[]
}

const VALID_PERMISSION_KEYS = [
  'pos_sales',
  'products_inventory',
  'purchases_suppliers',
  'inventory_counts_transfers',
  'returns',
  'reports',
  'expenses_cash',
] as const

type PermissionRow = {
  permission_key: string
  allowed: boolean
  branch_scope: string
  branch_ids: string[]
}

/**
 * تحميل سياق المدير المستقل.
 *
 * لا يعتمد على تسجيل دخول المالك.
 * مفتاح الخدمة لا يخرج من هذا الملف الخادمي.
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

  const branches: ManagerBranch[] = (
    branchesResult.data ?? []
  ).map((branch) => ({
    id: branch.id,
    name: branch.name,
    status: branch.status,
  }))

  if (branches.length === 0) {
    throw new Error('MANAGER_NO_ACTIVE_BRANCHES')
  }

  const activeBranchIds = branches.map(
    (branch) => branch.id
  )

  // قراءة صلاحيات المدير من خلال RPC آمن.
  const { data: permissionData, error: permissionError } =
    await admin.rpc('dokkan_manager_get_permissions', {
      p_store_id: session.storeId,
      p_manager_employee_id: session.managerEmployeeId,
      p_token_hash: session.tokenHash,
    })

  if (permissionError) {
    console.error(
      '[Manager Context] Permission lookup failed:',
      permissionError.code
    )

    throw new Error('MANAGER_PERMISSIONS_LOAD_FAILED')
  }

  const rows = Array.isArray(permissionData)
    ? (permissionData as PermissionRow[])
    : []

  const permissions: ManagerPermission[] = rows
    .filter(
      (row) =>
        VALID_PERMISSION_KEYS.includes(
          row.permission_key as
            (typeof VALID_PERMISSION_KEYS)[number]
        ) &&
        typeof row.allowed === 'boolean' &&
        (
          row.branch_scope === 'all_assigned' ||
          row.branch_scope === 'selected'
        )
    )
    .map((row) => {
      const permittedBranchIds =
        row.branch_scope === 'all_assigned'
          ? activeBranchIds
          : (Array.isArray(row.branch_ids)
              ? row.branch_ids
              : []
            ).filter((id) =>
              activeBranchIds.includes(id)
            )

      return {
        permissionKey: row.permission_key,
        allowed: row.allowed,
        branchScope: row.branch_scope as
          | 'all_assigned'
          | 'selected',
        branchIds: permittedBranchIds,
      }
    })

  return {
    storeId: store.id,
    storeName: store.name,
    managerEmployeeId: manager.id,
    managerName: manager.name,
    branches,
    branchIds: activeBranchIds,
    permissions,
  }
}

/**
 * التحقق من صلاحية المدير لواجهة أو عملية معينة.
 */
export function managerHasPermission(
  context: ManagerContext,
  permissionKey: string,
  branchId?: string
): boolean {
  const permission = context.permissions.find(
    (item) => item.permissionKey === permissionKey
  )

  if (!permission || !permission.allowed) {
    return false
  }

  if (!branchId) {
    return permission.branchIds.length > 0
  }

  return permission.branchIds.includes(branchId)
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