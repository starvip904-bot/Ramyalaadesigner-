import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import { readManagerSession } from '@/lib/manager-session'
import {
  managerHasPermission,
  requireManagerContext,
} from '@/lib/manager-context'
import { readCashierSession } from '@/lib/cashier-session'

export type IndependentPosContext = {
  actorKind: 'manager' | 'cashier'
  storeId: string
  storeName: string
  employeeId: string
  employeeName: string
  tokenHash: string
  branches: Array<{
    id: string
    name: string
    status: string
  }>
}

export async function getIndependentPosContext(): Promise<IndependentPosContext | null> {
  const managerSession = await readManagerSession()

  if (managerSession) {
    const context = await requireManagerContext()

    const permission = context.permissions.find(
      (item) => item.permissionKey === 'pos_sales'
    )

    if (
      !permission ||
      !managerHasPermission(context, 'pos_sales')
    ) {
      throw new Error('POS_PERMISSION_DENIED')
    }

    const allowedIds = new Set(permission.branchIds)

    const branches = context.branches.filter(
      (branch) => allowedIds.has(branch.id)
    )

    if (branches.length === 0) {
      throw new Error('POS_BRANCH_REQUIRED')
    }

    return {
      actorKind: 'manager',
      storeId: context.storeId,
      storeName: context.storeName,
      employeeId: context.managerEmployeeId,
      employeeName: context.managerName,
      tokenHash: managerSession.tokenHash,
      branches,
    }
  }

  const cashierSession = await readCashierSession()

  if (!cashierSession) {
    return null
  }

  const admin = createAdminClient()

  const [
    storeResult,
    employeeResult,
    branchResult,
    permissionResult,
    selectedBranchesResult,
  ] = await Promise.all([
    admin
      .from('dokkan_stores')
      .select('id, name, status, plan_code, free_transition_ends_at')
      .eq('id', cashierSession.storeId)
      .maybeSingle(),

    admin
      .from('dokkan_employees')
      .select('id, store_id, name, role, status')
      .eq('id', cashierSession.employeeId)
      .eq('store_id', cashierSession.storeId)
      .maybeSingle(),

    admin
      .from('dokkan_branches')
      .select('id, name, status')
      .eq('id', cashierSession.branchId)
      .eq('store_id', cashierSession.storeId)
      .eq('status', 'active')
      .maybeSingle(),

    admin
      .from('dokkan_employee_permission_rules')
      .select('allowed, branch_scope')
      .eq('store_id', cashierSession.storeId)
      .eq('employee_id', cashierSession.employeeId)
      .eq('permission_key', 'pos_sales')
      .maybeSingle(),

    admin
      .from('dokkan_employee_permission_branches')
      .select('branch_id')
      .eq('store_id', cashierSession.storeId)
      .eq('employee_id', cashierSession.employeeId)
      .eq('permission_key', 'pos_sales'),
  ])

  if (
    storeResult.error ||
    employeeResult.error ||
    branchResult.error ||
    permissionResult.error ||
    selectedBranchesResult.error
  ) {
    throw new Error('POS_CONTEXT_LOAD_FAILED')
  }

  const store = storeResult.data
  const employee = employeeResult.data
  const branch = branchResult.data
  const permission = permissionResult.data

  if (!store || store.status !== 'active') {
    throw new Error('CASHIER_STORE_NOT_ACTIVE')
  }

  if (
    store.plan_code === 'free' &&
    store.free_transition_ends_at &&
    new Date(store.free_transition_ends_at).getTime() <= Date.now()
  ) {
    throw new Error('FREE_TRANSITION_EXPIRED')
  }

  if (
    !employee ||
    employee.role !== 'cashier' ||
    employee.status !== 'active'
  ) {
    throw new Error('CASHIER_EMPLOYEE_NOT_ACTIVE')
  }

  if (!branch) {
    throw new Error('CASHIER_BRANCH_NOT_ACTIVE')
  }

  if (!permission?.allowed) {
    throw new Error('POS_PERMISSION_DENIED')
  }

  const allowedBranchIds =
    permission.branch_scope === 'all_assigned'
      ? [cashierSession.branchId]
      : (selectedBranchesResult.data ?? []).map(
          (item) => item.branch_id
        )

  if (!allowedBranchIds.includes(cashierSession.branchId)) {
    throw new Error('POS_BRANCH_ACCESS_DENIED')
  }

  return {
    actorKind: 'cashier',
    storeId: store.id,
    storeName: store.name,
    employeeId: employee.id,
    employeeName: employee.name,
    tokenHash: cashierSession.tokenHash,
    branches: [branch],
  }
}