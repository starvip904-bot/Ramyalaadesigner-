import 'server-only'

import { requireRedaContext } from '@/lib/reda-scope'
import { requireManagerContext } from '@/lib/manager-context'
import { readManagerSession } from '@/lib/manager-session'
import { getIndependentPosContext } from '@/lib/independent-pos-context'

export type DokkanActorKind = 'owner' | 'manager' | 'cashier'

export type DokkanActorBranch = {
  id: string
  name: string
  status: string
}

export type DokkanActorPermission = {
  permissionKey: string
  allowed: boolean
  branchIds: string[]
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
  permissions: DokkanActorPermission[]
}

export type DokkanCashierActorContext = BaseActorContext & {
  actorKind: 'cashier'
  employeeId: string
  tokenHash: string
  permissions: DokkanActorPermission[]
}

export type DokkanActorContext =
  | DokkanOwnerContext
  | DokkanManagerActorContext
  | DokkanCashierActorContext

/**
 * تحديد هوية المستخدم الحالي داخل دكان.
 *
 * يدعم:
 * - المالك من خلال تسجيل الدخول المعتاد.
 * - المدير من خلال جلسته المستقلة.
 * - الكاشير من خلال جلسته المستقلة.
 *
 * لا ينشئ جلسات ولا يغيّر تسجيل الدخول
 * ولا ينفذ عمليات كتابة على قاعدة البيانات.
 */
export async function getDokkanActorContext(): Promise<DokkanActorContext> {
  // أولاً: جلسة المدير المستقلة.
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
      permissions: manager.permissions.map((permission) => ({
        permissionKey: permission.permissionKey,
        allowed: permission.allowed,
        branchIds: [...permission.branchIds],
      })),
    }
  }

  // ثانياً: جلسة الكاشير المستقلة.
  const independent = await getIndependentPosContext()

  if (independent?.actorKind === 'cashier') {
    const branchIds = independent.branches.map(
      (branch) => branch.id
    )

    return {
      actorKind: 'cashier',
      storeId: independent.storeId,
      storeName: independent.storeName,
      displayName: independent.employeeName,
      employeeId: independent.employeeId,
      tokenHash: independent.tokenHash,
      branches: independent.branches,
      branchIds,
      permissions: [
        {
          permissionKey: 'pos_sales',
          allowed: true,
          branchIds,
        },
      ],
    }
  }

  // ثالثاً: تسجيل دخول المالك المعتاد.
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

  const permission = actor.permissions.find(
    (item) => item.permissionKey === permissionKey
  )

  if (!permission || !permission.allowed) {
    return false
  }

  // لا نسمح بتجاوز نطاق الفروع المحدد للصلاحية.
  if (branchId) {
    return permission.branchIds.includes(branchId)
  }

  // عند عدم تحديد فرع، يجب وجود فرع واحد مسموح به على الأقل.
  return permission.branchIds.length > 0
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