'use server'

import { revalidatePath } from 'next/cache'
import { requireRedaContext } from '@/lib/reda-scope'

type EmployeeRole = 'manager' | 'cashier' | 'stock_manager' | 'viewer'

type EmployeeInput = {
  name: string
  phone?: string
  role?: EmployeeRole
  branchId?: string | null
  branchIds?: string[]
}

async function getEmployeeContext() {
  return requireRedaContext(['owner', 'admin', 'manager'])
}

function validateNameAndPhone(input: EmployeeInput) {
  const name = input.name?.trim()

  if (!name || name.length < 2 || name.length > 120) {
    throw new Error('اسم الموظف يجب أن يكون من 2 إلى 120 حرفًا')
  }

  if (input.phone && input.phone.trim().length > 40) {
    throw new Error('رقم الهاتف أطول من المسموح')
  }

  return name
}

function validateRole(role?: EmployeeRole) {
  const roles: EmployeeRole[] = [
    'manager',
    'cashier',
    'stock_manager',
    'viewer',
  ]

  if (!role || !roles.includes(role)) {
    throw new Error('نوع الموظف غير صحيح')
  }

  return role
}

function getRequestedBranchIds(input: EmployeeInput) {
  const requested = Array.isArray(input.branchIds)
    ? input.branchIds
    : input.branchId
      ? [input.branchId]
      : []

  return [...new Set(
    requested
      .filter((id): id is string => typeof id === 'string')
      .map((id) => id.trim())
      .filter(Boolean)
  )]
}

async function validateBranches(
  context: Awaited<ReturnType<typeof getEmployeeContext>>,
  branchIds: string[]
) {
  if (branchIds.length === 0) return []

  const { data, error } = await context.supabase
    .from('dokkan_branches')
    .select('id')
    .eq('store_id', context.storeId)
    .eq('status', 'active')
    .in('id', branchIds)

  if (error) {
    console.error('[Employees] Branch validation failed:', error.code)
    throw new Error('تعذر التحقق من الفروع المحددة')
  }

  const validIds = new Set((data ?? []).map((branch) => branch.id))

  if (
    validIds.size !== branchIds.length ||
    branchIds.some((id) => !validIds.has(id))
  ) {
    throw new Error('يوجد فرع غير صحيح أو غير نشط ضمن الاختيارات')
  }

  return branchIds
}

async function getManagerBranchIds(
  context: Awaited<ReturnType<typeof getEmployeeContext>>
) {
  const { data, error } = await context.supabase
    .from('dokkan_member_branches')
    .select('branch_id')
    .eq('store_id', context.storeId)
    .eq('member_id', context.membership.id)

  if (error) {
    console.error('[Employees] Manager branches lookup failed:', error.code)
    throw new Error('تعذر التحقق من فروع المدير')
  }

  return new Set((data ?? []).map((item) => item.branch_id))
}

async function ensureManagerCanAccessEmployee(
  context: Awaited<ReturnType<typeof getEmployeeContext>>,
  employeeId: string
) {
  const managerBranchIds = await getManagerBranchIds(context)

  const { data, error } = await context.supabase
    .from('dokkan_employee_branches')
    .select('branch_id')
    .eq('store_id', context.storeId)
    .eq('employee_id', employeeId)

  if (error) {
    console.error(
      '[Employees] Employee assignments lookup failed:',
      error.code
    )
    throw new Error('تعذر التحقق من فروع الموظف')
  }

  const canAccess = (data ?? []).some((assignment) =>
    managerBranchIds.has(assignment.branch_id)
  )

  if (!canAccess) {
    throw new Error('ليس لديك صلاحية الوصول إلى هذا الموظف')
  }
}

export async function createEmployee(input: EmployeeInput) {
  const context = await getEmployeeContext()

  if (!['owner', 'admin'].includes(context.membership.role)) {
    throw new Error('ليس لديك صلاحية إضافة موظفين')
  }

  const name = validateNameAndPhone(input)
  const role = validateRole(input.role)

  const requestedBranchIds = getRequestedBranchIds(input)
  const branchIds = await validateBranches(context, requestedBranchIds)

  const { data, error } = await context.supabase.rpc(
    'dokkan_create_employee',
    {
      p_store_id: context.storeId,
      p_name: name,
      p_phone: input.phone?.trim() || null,
      p_email: null,
      p_role: role,
      p_branch_ids: branchIds,
      p_create_invitation: false,
    }
  )

  if (error || !data) {
    console.error('[Employees] Create RPC failed:', error?.code)
    throw new Error('تعذر إضافة الموظف')
  }

  revalidatePath('/employees')
  return data as string
}

export async function updateEmployee(
  id: string,
  input: EmployeeInput
) {
  const context = await getEmployeeContext()

  if (!id) {
    throw new Error('معرف الموظف غير صحيح')
  }

  const name = validateNameAndPhone(input)
  const callerRole = context.membership.role
  const isManager = callerRole === 'manager'
  const isOwnerOrAdmin = ['owner', 'admin'].includes(callerRole)

  if (!isManager && !isOwnerOrAdmin) {
    throw new Error('ليس لديك صلاحية تعديل الموظفين')
  }

  const { data: currentEmployee, error: employeeError } =
    await context.supabase
      .from('dokkan_employees')
      .select('id, role')
      .eq('id', id)
      .eq('store_id', context.storeId)
      .maybeSingle()

  if (employeeError || !currentEmployee) {
    throw new Error('الموظف غير موجود أو لا يمكن الوصول إليه')
  }

  if (isManager) {
    await ensureManagerCanAccessEmployee(context, id)
  }

  let requestedRole: EmployeeRole | null = null
  let validatedBranchIds: string[] = []
  let branchIdsProvided = false

  if (isOwnerOrAdmin) {
    requestedRole = input.role
      ? validateRole(input.role)
      : currentEmployee.role

    // An explicit array supports multiple branches, including [] to clear.
    // A non-empty legacy branchId supports the old single-branch UI.
    // branchId: null is ignored to preserve existing assignments.
    branchIdsProvided =
      Array.isArray(input.branchIds) ||
      (typeof input.branchId === 'string' && input.branchId.trim().length > 0)

    if (branchIdsProvided) {
      const requestedBranchIds = getRequestedBranchIds(input)
      validatedBranchIds = await validateBranches(
        context,
        requestedBranchIds
      )
    }
  }

  // Managers can update basic information only.
  // Their submitted role/branch values are deliberately ignored.
  if (isManager) {
    requestedRole = null
    branchIdsProvided = false
    validatedBranchIds = []
  }

  if (isOwnerOrAdmin && branchIdsProvided) {
    const {
      count: attendanceCount,
      error: attendanceError,
    } = await context.supabase
      .from('dokkan_employee_monthly_attendance')
      .select('id', { count: 'exact', head: true })
      .eq('employee_id', id)
      .eq('store_id', context.storeId)

    if (attendanceError) {
      console.error(
        '[Employees] Attendance lookup failed:',
        attendanceError.code
      )
      throw new Error(
        'تعذر التحقق من سجلات حضور الموظف. حاول مرة أخرى'
      )
    }

    if ((attendanceCount ?? 0) > 0) {
      const { data: currentAssignments, error: assignmentsError } =
        await context.supabase
          .from('dokkan_employee_branches')
          .select('branch_id')
          .eq('store_id', context.storeId)
          .eq('employee_id', id)

      if (assignmentsError) {
        throw new Error('تعذر تحميل تعيينات فروع الموظف')
      }

      const currentBranchIds = [
        ...new Set(
          (currentAssignments ?? []).map((item) => item.branch_id)
        ),
      ].sort()

      const nextBranchIds = [...validatedBranchIds].sort()

      if (
        JSON.stringify(nextBranchIds) !==
        JSON.stringify(currentBranchIds)
      ) {
        throw new Error(
          'لا يمكن تغيير فروع الموظف لوجود سجلات حضور سابقة. حفاظًا على سجل الحضور، يجب الإبقاء على تعيينات الفروع الحالية.'
        )
      }
    }
  }

  const { data, error } = await context.supabase.rpc(
    'dokkan_update_employee',
    {
      p_store_id: context.storeId,
      p_employee_id: id,
      p_name: name,
      p_phone: input.phone?.trim() || null,
      p_email: null,
      p_email_provided: false,
      p_role: isOwnerOrAdmin ? requestedRole : null,
      p_branch_ids: isOwnerOrAdmin ? validatedBranchIds : [],
      p_branches_provided: isOwnerOrAdmin && branchIdsProvided,
    }
  )

  if (error || !data) {
    console.error('[Employees] Update RPC failed:', error?.code)
    throw new Error('تعذر تعديل بيانات الموظف')
  }

  revalidatePath('/employees')
  return data as string
}

export async function setEmployeeStatus(
  id: string,
  status: 'active' | 'inactive'
) {
  const context = await getEmployeeContext()

  if (!id || !['active', 'inactive'].includes(status)) {
    throw new Error('بيانات الموظف غير صحيحة')
  }

  if (!['owner', 'admin'].includes(context.membership.role)) {
    throw new Error('ليس لديك صلاحية تغيير حالة الموظف')
  }

  const { data, error } = await context.supabase.rpc(
    'dokkan_set_employee_status',
    {
      p_store_id: context.storeId,
      p_employee_id: id,
      p_next_status: status,
    }
  )

  if (error || !data) {
    console.error('[Employees] Status RPC failed:', error?.code)
    throw new Error('تعذر تحديث حالة الموظف')
  }

  revalidatePath('/employees')
  return true
}