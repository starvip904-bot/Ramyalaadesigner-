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
  permission_key: PermissionKey
  allowed: boolean
  branch_scope: 'all_assigned' | 'selected'
  branch_ids: string[]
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
      !PERMISSIONS.includes(permission.permission_key) ||
      uniqueKeys.has(permission.permission_key) ||
      typeof permission.allowed !== 'boolean' ||
      !['all_assigned', 'selected'].includes(permission.branch_scope) ||
      !Array.isArray(permission.branch_ids)
    ) {
      throw new Error('يوجد إعداد صلاحية غير صحيح')
    }

    uniqueKeys.add(permission.permission_key)

    if (
      permission.allowed &&
      permission.branch_scope === 'selected' &&
      permission.branch_ids.length === 0
    ) {
      throw new Error('اختر فرعًا واحدًا على الأقل لهذه الصلاحية')
    }

    const { error } = await context.supabase.rpc(
      'dokkan_employee_set_permission',
      {
        p_store_id: context.storeId,
        p_employee_id: employeeId,
        p_permission_key: permission.permission_key,
        p_allowed: permission.allowed,
        p_branch_scope: permission.allowed
          ? permission.branch_scope
          : 'all_assigned',
        p_branch_ids:
          permission.allowed && permission.branch_scope === 'selected'
            ? permission.branch_ids
            : [],
      }
    )

    if (error) {
      console.error(
        '[Employee Access] Permission save failed:',
        permission.permission_key,
        error.code
      )

      throw new Error('تعذر حفظ الصلاحيات. راجع الإعدادات وحاول مرة أخرى')
    }
  }

  revalidatePath('/employees')

  return { success: true }
}