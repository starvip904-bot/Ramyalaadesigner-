'use server'

import { revalidatePath } from 'next/cache'

import { createAdminClient } from '@/lib/supabase/admin'
import { requireManagerSession } from '@/lib/manager-session'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const PERMISSION_KEYS = [
  'pos_sales',
  'products_inventory',
  'purchases_suppliers',
  'inventory_counts_transfers',
  'returns',
  'reports',
  'expenses_cash',
] as const

type PermissionKey =
  (typeof PERMISSION_KEYS)[number]

type ManagerPermissionInput = {
  employeeId: string
  permissionKey: PermissionKey
  allowed: boolean
  branchIds: string[]
}

/**
 * المدير يمنح الموظف صلاحياته في حدود:
 * - الصلاحيات الممنوحة للمدير نفسه.
 * - الفروع المسموح للمدير بالعمل عليها.
 * - الفروع المعين عليها الموظف المستهدف.
 *
 * التحقق النهائي يتم داخل قاعدة البيانات أيضًا.
 */
export async function setManagerEmployeePermission(
  input: ManagerPermissionInput
) {
  if (!input || typeof input !== 'object') {
    throw new Error('MANAGER_PERMISSION_INPUT_INVALID')
  }

  if (!UUID_PATTERN.test(input.employeeId)) {
    throw new Error('معرّف الموظف غير صحيح')
  }

  if (
    !PERMISSION_KEYS.includes(input.permissionKey)
  ) {
    throw new Error('نوع الصلاحية غير صحيح')
  }

  if (typeof input.allowed !== 'boolean') {
    throw new Error('حالة الصلاحية غير صحيحة')
  }

  if (!Array.isArray(input.branchIds)) {
    throw new Error('قائمة الفروع غير صحيحة')
  }

  const branchIds = input.allowed
    ? input.branchIds
    : []

  if (input.allowed && branchIds.length === 0) {
    throw new Error('يجب اختيار فرع واحد على الأقل')
  }

  if (
    branchIds.length > 100 ||
    branchIds.some(
      (branchId) =>
        typeof branchId !== 'string' ||
        !UUID_PATTERN.test(branchId)
    )
  ) {
    throw new Error('اختيار الفروع غير صحيح')
  }

  if (
    new Set(branchIds).size !== branchIds.length
  ) {
    throw new Error('يوجد فرع مكرر في الاختيار')
  }

  const session = await requireManagerSession()
  const supabase = createAdminClient()

  const { error } = await supabase.rpc(
    'dokkan_manager_set_employee_permission',
    {
      p_store_id: session.storeId,
      p_manager_employee_id: session.managerEmployeeId,
      p_employee_id: input.employeeId,
      p_permission_key: input.permissionKey,
      p_allowed: input.allowed,
      p_branch_ids: branchIds,
      p_token_hash: session.tokenHash,
    }
  )

  if (error) {
    console.error(
      '[Manager Access] Permission update failed:',
      error.code
    )

    const message = error.message ?? ''

    if (message.includes('MANAGER_SESSION_INVALID')) {
      throw new Error('جلسة المدير غير صالحة. سجّل الدخول مرة أخرى.')
    }

    if (message.includes('MANAGER_PERMISSION_NOT_GRANTED')) {
      throw new Error('لا تملك صلاحية منح هذا النوع من الصلاحيات.')
    }

    if (message.includes('BRANCH_OUTSIDE_MANAGER_SCOPE')) {
      throw new Error('لا يمكنك منح صلاحية على فرع خارج نطاقك.')
    }

    if (message.includes('MANAGER_CANNOT_EDIT_ANOTHER_MANAGER')) {
      throw new Error('لا يمكنك تعديل صلاحيات مدير آخر.')
    }

    if (message.includes('TARGET_EMPLOYEE_UNAVAILABLE')) {
      throw new Error('الموظف غير متاح أو غير نشط.')
    }

    throw new Error('تعذر حفظ صلاحيات الموظف.')
  }

  revalidatePath('/employees')

  return {
    success: true,
  }
}