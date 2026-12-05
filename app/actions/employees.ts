
'use server'

import { revalidatePath } from 'next/cache'
import { requireRedaContext } from '@/lib/reda-scope'

type EmployeeRole = 'manager' | 'cashier' | 'stock_manager' | 'viewer'

type EmployeeInput = {
  name: string
  phone?: string
  role?: EmployeeRole
  branchId?: string | null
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
  const requested = input.branchId ? [input.branchId] : []
  return [...new Set(requested)]
}

async function validateBranch(
  context: Awaited<ReturnType<typeof getEmployeeContext>>,
  branchId?: string | null
) {
  if (!branchId) return null

  const { data, error } = await context.supabase
    .from('dokkan_branches')
    .select('id')
    .eq('id', branchId)
    .eq('store_id', context.storeId)
    .eq('status', 'active')
    .maybeSingle()

  if (error || !data) {
    throw new Error('الفرع غير صحيح أو غير نشط')
  }

  return data.id
}

export async function createEmployee(input: EmployeeInput) {
  const context = await getEmployeeContext()

  if (!['owner', 'admin'].includes(context.membership.role)) {
    throw new Error('ليس لديك صلاحية إضافة موظفين')
  }

  const name = validateNameAndPhone(input)
  const role = validateRole(input.role)
  const branchId = await validateBranch(context, input.branchId)
  const branchIds = getRequestedBranchIds({ ...input, branchId })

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
      .select('id, branch_id, role')
      .eq('id', id)
      .eq('store_id', context.storeId)
      .maybeSingle()

  if (employeeError || !currentEmployee) {
    throw new Error('الموظف غير موجود أو لا يمكن الوصول إليه')
  }

  const requestedRole = input.role
    ? validateRole(input.role)
    : currentEmployee.role

  const requestedBranchId = await validateBranch(
    context,
    input.branchId
  )

  // المدير يستطيع تعديل الاسم والهاتف فقط.
  // إذا أرسلت الواجهة الدور والفرع الحاليين، نسمح بهما دون تغيير.
  if (
    isManager &&
    (
      requestedRole !== currentEmployee.role ||
      requestedBranchId !== currentEmployee.branch_id
    )
  ) {
    throw new Error('المدير يستطيع تعديل الاسم ورقم الهاتف فقط')
  }

  const branchChanged =
    requestedBranchId !== currentEmployee.branch_id

  // حماية سجلات الحضور من تغيير الفرع أو نقل الموظف مباشرة.
  if (branchChanged) {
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
      throw new Error(
        'لا يمكن تغيير فرع الموظف لوجود سجلات حضور سابقة. ستظل سجلات الحضور مرتبطة بالفرع الذي تم تسجيلها فيه. سيتم توفير آلية نقل آمنة تحفظ السجلات القديمة لاحقًا.'
      )
    }
  }

  const branchIds = getRequestedBranchIds({
    ...input,
    branchId: requestedBranchId,
  })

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
      p_branch_ids: isOwnerOrAdmin ? branchIds : [],
      p_branches_provided: isOwnerOrAdmin,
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
