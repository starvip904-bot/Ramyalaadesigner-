import 'server-only'

import { requireRedaContext } from '@/lib/reda-scope'
import {
  managerHasPermission,
  requireManagerContext,
} from '@/lib/manager-context'
import { readManagerSession } from '@/lib/manager-session'
import { getIndependentPosContext } from '@/lib/independent-pos-context'

export type DokkanActorKind = 'owner' | 'manager' | 'cashier'

export type DokkanActorBranch = {
  id: string
  name: string
  status: string
}

type BaseActorContext = {
  actorKind: DokkanActorKind
  storeId: string
  storeName: string
  displayName: string
  branches: DokkanActorBranch[]
  branchIds: string[]
}

export type DokkanOwnerContext = BaseActorContext & {
  actorKind: 'owner'
  userId: string
  email: string
  role: string
  permissions: ['*']
}

export type DokkanManagerActorContext = BaseActorContext & {
  actorKind: 'manager'
  employeeId: string
  tokenHash: string
  permissions: string[]
}

export type DokkanCashierActorContext = BaseActorContext & {
  actorKind: 'cashier'
  employeeId: string
  tokenHash: string
  permissions: ['pos_sales']
}

export type DokkanActorContext =
  | DokkanOwnerContext
  | DokkanManagerActorContext
  | DokkanCashierActorContext

/**
 * تحديد هوية المستخدم الحالي داخل دكان.
 *
 * ترتيب التحقق:
 * 1. جلسة المدير المستقلة.
 * 2. جلسة الكاشير المستقلة.
 * 3. تسجيل دخول مالك المتجر المعتاد.
 *
 * لا ينشئ جلسات جديدة ولا يغيّر تسجيل الدخول
 * ولا ينفذ أي عمليات كتابة على قاعدة البيانات.
 */
export async function getDokkanActorContext(): Promise<DokkanActorContext> {
  // أولاً: التحقق من جلسة المدير المستقلة.
  const managerSession = await readManagerSession()

  if (managerSession) {
    const manager = await requireManagerContext()

    return {
      actorKind: 'manager',
      storeId: manager.storeId,
      storeName: manager.storeName,
      displayName: manager.managerName,
      employeeId: manager.managerEmployeeId,
      tokenHash: managerSession.tokenHash,
      branches: manager.branches,
      branchIds: manager.branchIds,
      permissions: manager.permissions
        .filter((permission) => permission.allowed)
        .map((permission) => permission.permissionKey),
    }
  }

  // ثانياً: التحقق من جلسة الكاشير المستقلة.
  const independent = await getIndependentPosContext()

  if (independent?.actorKind === 'cashier') {
    return {
      actorKind: 'cashier',
      storeId: independent.storeId,
      storeName: independent.storeName,
      displayName: independent.employeeName,
      employeeId: independent.employeeId,
      tokenHash: independent.tokenHash,
      branches: independent.branches,
      branchIds: independent.branches.map((branch) => branch.id),
      permissions: ['pos_sales'],
    }
  }

  // ثالثاً: التحقق من تسجيل دخول المالك المعتاد.
  const owner = await requireRedaContext(['owner', 'admin'])

  return {
    actorKind: 'owner',
    storeId: owner.storeId,
    storeName: owner.storeName,
    displayName:
      owner.membership.display_name ||
      owner.user.user_metadata?.display_name ||
      owner.user.email ||
      'مالك المتجر',
    userId: owner.user.id,
    email: owner.user.email || '',
    role: owner.membership.role,
    branches: [],
    branchIds: [],
    permissions: ['*'],
  }
}

/**
 * فحص صلاحية المستخدم الحالي.
 */
export function dokkanActorHasPermission(
  actor: DokkanActorContext,
  permissionKey: string,
  branchId?: string
): boolean {
  // المالك له جميع الصلاحيات.
  if (actor.actorKind === 'owner') {
    return true
  }

  // الكاشير صلاحياته محدودة.
  if (actor.actorKind === 'cashier') {
    return (
      permissionKey === 'pos_sales' &&
      (!branchId || actor.branchIds.includes(branchId))
    )
  }

  // المدير: التحقق من صلاحياته وفروعه.
  if (!actor.permissions.includes(permissionKey)) {
    return false
  }

  if (branchId && !actor.branchIds.includes(branchId)) {
    return false
  }

  return true
}

/**
 * فرض الصلاحية قبل تنفيذ العملية.
 */
export function requireDokkanActorPermission(
  actor: DokkanActorContext,
  permissionKey: string,
  branchId?: string
): void {
  if (
    !dokkanActorHasPermission(
      actor,
      permissionKey,
      branchId
    )
  ) {
    throw new Error('DOKKAN_PERMISSION_DENIED')
  }
}

/**
 * التأكد من أن الفرع مسموح للمستخدم الحالي.
 */
export function requireDokkanActorBranch(
  actor: DokkanActorContext,
  branchId: string
): DokkanActorBranch {
  if (!branchId) {
    throw new Error('BRANCH_ID_REQUIRED')
  }

  if (actor.actorKind === 'owner') {
    throw new Error(
      'OWNER_BRANCH_LOOKUP_REQUIRES_STORE_BRANCH_QUERY'
    )
  }

  const branch = actor.branches.find(
    (item) => item.id === branchId
  )

  if (!branch) {
    throw new Error('DOKKAN_BRANCH_ACCESS_DENIED')
  }

  return branch
}