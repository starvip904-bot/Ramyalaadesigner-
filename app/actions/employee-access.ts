'use server'

import { revalidatePath } from 'next/cache'
import { requireRedaContext } from '@/lib/reda-scope'

const PERMISSIONS = [
  'pos_sales',
  'products_inventory',
  'purchases_suppliers',
  'inventory_counts_transfers',
  'returns',
  'reports',
  'expenses_cash',
] as const

type PermissionKey = (typeof PERMISSIONS)[number]

type PermissionInput = {
  permissionKey: PermissionKey
  allowed: boolean
  branchScope: 'all_assigned' | 'selected'
  branchIds: string[]
}

export async function getEmployeeAccessConfig(employeeId: string) {
  const context = await requireRedaContext(['owner', 'admin'])

  if (!employeeId) {
    throw new Error('معرف الموظف غير صحيح')
  }

  const { data, error } = await context.supabase.rpc(
    'dokkan_employee_get_access_config',
    {
      p_store_id: context.storeId,
      p_employee_id: employeeId,
    }
  )

  if (error || !data) {
    console.error('[Employee Access] Read failed:', error?.code)
    throw new Error('تعذر تحميل إعدادات صلاحيات الموظف')
  }

  return data
}

export async function saveEmployeeAccessConfig(
  employeeId: string,
  permissions: PermissionInput[]
) {
  const context = await requireRedaContext(['owner', 'admin'])

  if (!employeeId || !Array.isArray(permissions)) {
    throw new Error('بيانات الصلاحيات غير صحيحة')
  }

  const uniqueKeys = new Set<string>()

  for (const permission of permissions) {
    if (
      !PERMISSIONS.includes(permission.permissionKey) ||
      uniqueKeys.has(permission.permissionKey) ||
      typeof permission.allowed !== 'boolean' ||
      !['all_assigned', 'selected'].includes(permission.branchScope) ||
      !Array.isArray(permission.branchIds)
    ) {
      throw new Error('يوجد إعداد صلاحية غير صحيح')
    }

    uniqueKeys.add(permission.permissionKey)

    if (
      permission.allowed &&
      permission.branchScope === 'selected' &&
      permission.branchIds.length === 0
    ) {
      throw new Error('اختر فرعًا واحدًا على الأقل لهذه الصلاحية')
    }

    const { error } = await context.supabase.rpc(
      'dokkan_employee_set_permission',
      {
        p_store_id: context.storeId,
        p_employee_id: employeeId,
        p_permission_key: permission.permissionKey,
        p_allowed: permission.allowed,
        p_branch_scope: permission.allowed
          ? permission.branchScope
          : 'all_assigned',
        p_branch_ids:
          permission.allowed && permission.branchScope === 'selected'
            ? permission.branchIds
            : [],
      }
    )

    if (error) {
      console.error(
        '[Employee Access] Permission save failed:',
        permission.permissionKey,
        error.code
      )
      throw new Error('تعذر حفظ الصلاحيات. راجع الإعدادات وحاول مرة أخرى')
    }
  }

  revalidatePath('/employees')

  return { success: true }
}