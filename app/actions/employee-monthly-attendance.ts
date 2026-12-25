
'use server'

import { revalidatePath } from 'next/cache'
import { requireRedaContext, requireRedaBranch } from '@/lib/reda-scope'

export type MonthlyAttendanceStatus =
  | 'present'
  | 'absent'
  | 'leave'
  | 'rest_day'

export type SaveMonthlyAttendanceInput = {
  employeeId: string
  branchId: string
  workDate: string
  status: MonthlyAttendanceStatus
  checkInAt?: string | null
  checkOutAt?: string | null
  notes?: string | null
  changeReason?: string | null
}

export type EmployeePunchInput = {
  employeeId: string
  branchId: string
  workDate: string
  timestamp: string
  action: 'check_in' | 'check_out'
}

const ATTENDANCE_TABLE = 'dokkan_employee_monthly_attendance'
const HISTORY_TABLE = 'dokkan_employee_monthly_attendance_history'
const EMPLOYEES_TABLE = 'dokkan_employees'
const EMPLOYEE_BRANCHES_TABLE = 'dokkan_employee_branches'

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false

  const date = new Date(`${value}T00:00:00.000Z`)

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  )
}

function isValidMonth(value: string) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
}

function getMonthRange(month: string) {
  const [year, monthNumber] = month.split('-').map(Number)
  const startDate = `${month}-01`
  const nextMonth = new Date(Date.UTC(year, monthNumber, 1))

  return {
    startDate,
    endDate: nextMonth.toISOString().slice(0, 10),
  }
}

function normalizeTimestamp(value?: string | null) {
  if (!value) return null

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    throw new Error('وقت الحضور أو الانصراف غير صحيح')
  }

  return date.toISOString()
}

function validateAttendanceInput(input: SaveMonthlyAttendanceInput) {
  if (!input.employeeId || !input.branchId) {
    throw new Error('يجب تحديد الموظف والفرع')
  }

  if (!isValidDate(input.workDate)) {
    throw new Error('تاريخ اليوم غير صحيح')
  }

  const allowedStatuses: MonthlyAttendanceStatus[] = [
    'present',
    'absent',
    'leave',
    'rest_day',
  ]

  if (!allowedStatuses.includes(input.status)) {
    throw new Error('حالة الحضور غير صحيحة')
  }

  const notes = input.notes?.trim() || null

  if (notes && notes.length > 1000) {
    throw new Error('الملاحظات أطول من المسموح')
  }

  let checkInAt = normalizeTimestamp(input.checkInAt)
  let checkOutAt = normalizeTimestamp(input.checkOutAt)

  if (input.status !== 'present') {
    checkInAt = null
    checkOutAt = null
  }

  if (checkOutAt && !checkInAt) {
    throw new Error('يجب تسجيل وقت الحضور قبل الانصراف')
  }

  if (
    checkInAt &&
    checkOutAt &&
    new Date(checkOutAt).getTime() <
      new Date(checkInAt).getTime()
  ) {
    throw new Error('وقت الانصراف لا يمكن أن يسبق وقت الحضور')
  }

  return { checkInAt, checkOutAt, notes }
}

async function getAssignedEmployee(
  supabase: Awaited<ReturnType<typeof requireRedaContext>>['supabase'],
  storeId: string,
  employeeId: string,
  branchId: string
) {
  const { data: employee, error: employeeError } = await supabase
    .from(EMPLOYEES_TABLE)
    .select('id, status')
    .eq('id', employeeId)
    .eq('store_id', storeId)
    .maybeSingle()

  if (employeeError) {
    console.error(
      '[MonthlyAttendance] Employee lookup failed:',
      employeeError.code
    )
    throw new Error('تعذر التحقق من بيانات الموظف')
  }

  if (!employee) {
    throw new Error('الموظف غير موجود في هذا المتجر')
  }

  if (employee.status !== 'active') {
    throw new Error('لا يمكن تسجيل حضور موظف غير نشط')
  }

  const { data: assignment, error: assignmentError } = await supabase
    .from(EMPLOYEE_BRANCHES_TABLE)
    .select('employee_id')
    .eq('employee_id', employeeId)
    .eq('store_id', storeId)
    .eq('branch_id', branchId)
    .maybeSingle()

  if (assignmentError) {
    console.error(
      '[MonthlyAttendance] Branch assignment lookup failed:',
      assignmentError.code
    )
    throw new Error('تعذر التحقق من تعيين الموظف للفرع')
  }

  if (!assignment) {
    throw new Error('الموظف غير معين للعمل في الفرع المحدد')
  }

  return employee
}

export async function getMonthlyEmployeeAttendance(
  branchId: string,
  month: string
) {
  const context = await requireRedaContext([
    'owner',
    'admin',
    'manager',
  ])

  if (!branchId) {
    throw new Error('يجب تحديد الفرع')
  }

  if (!isValidMonth(month)) {
    throw new Error('الشهر المحدد غير صحيح')
  }

  await requireRedaBranch(branchId)

  const { startDate, endDate } = getMonthRange(month)

  const { data: attendance, error } = await context.supabase
    .from(ATTENDANCE_TABLE)
    .select(`
      id,
      store_id,
      branch_id,
      employee_id,
      work_date,
      check_in_at,
      check_out_at,
      status,
      notes,
      change_reason,
      created_by,
      updated_by,
      created_at,
      updated_at
    `)
    .eq('store_id', context.storeId)
    .eq('branch_id', branchId)
    .gte('work_date', startDate)
    .lt('work_date', endDate)
    .order('work_date', { ascending: true })

  if (error) {
    console.error('[MonthlyAttendance] Load failed:', error.code)
    throw new Error('تعذر تحميل سجلات الحضور')
  }

  const records = attendance ?? []
  const attendanceIds = records.map((item) => item.id)

  let history: Record<string, unknown>[] = []

  if (attendanceIds.length > 0) {
    const { data: historyRows, error: historyError } =
      await context.supabase
        .from(HISTORY_TABLE)
        .select(`
          id,
          attendance_id,
          employee_id,
          action_type,
          changed_by,
          change_reason,
          before_snapshot,
          after_snapshot,
          changed_at
        `)
        .eq('store_id', context.storeId)
        .eq('branch_id', branchId)
        .in('attendance_id', attendanceIds)
        .order('changed_at', { ascending: false })

    if (historyError) {
      console.error(
        '[MonthlyAttendance] History load failed:',
        historyError.code
      )
      throw new Error('تعذر تحميل سجل تعديلات الحضور')
    }

    history = (historyRows ?? []) as Record<string, unknown>[]
  }

  return { attendance: records, history }
}

/**
 * تسجيل حضور أو انصراف موظف.
 * الحضور ينشئ سجل اليوم، والانصراف يحدث نفس السجل.
 */
export async function registerEmployeePunch(
  input: EmployeePunchInput
) {
  const context = await requireRedaContext([
    'owner',
    'admin',
    'manager',
  ])

  if (!input.employeeId || !input.branchId) {
    throw new Error('يجب تحديد الموظف والفرع')
  }

  if (!isValidDate(input.workDate)) {
    throw new Error('تاريخ التسجيل غير صحيح')
  }

  if (!['check_in', 'check_out'].includes(input.action)) {
    throw new Error('نوع التسجيل غير صحيح')
  }

  const timestamp = normalizeTimestamp(input.timestamp)

  if (!timestamp) {
    throw new Error('وقت التسجيل مطلوب')
  }

  await requireRedaBranch(input.branchId)

  await getAssignedEmployee(
    context.supabase,
    context.storeId,
    input.employeeId,
    input.branchId
  )

  const { data: existing, error: existingError } =
    await context.supabase
      .from(ATTENDANCE_TABLE)
      .select(`
        id,
        branch_id,
        status,
        check_in_at,
        check_out_at
      `)
      .eq('store_id', context.storeId)
      .eq('employee_id', input.employeeId)
      .eq('work_date', input.workDate)
      .maybeSingle()

  if (existingError) {
    console.error(
      '[EmployeePunch] Existing record lookup failed:',
      existingError.code
    )
    throw new Error('تعذر التحقق من تسجيلات الموظف لهذا اليوم')
  }

  if (existing && existing.branch_id !== input.branchId) {
    throw new Error(
      'للموظف تسجيل اليوم في فرع آخر، ولا يمكن تسجيله مرة ثانية في فرع مختلف'
    )
  }

  if (input.action === 'check_in') {
    if (existing?.check_in_at) {
      throw new Error('تم تسجيل حضور الموظف بالفعل اليوم')
    }

    const values = {
      status: 'present',
      check_in_at: timestamp,
      check_out_at: null,
      change_reason: 'تسجيل حضور الموظف',
      updated_by: context.user.id,
      updated_at: new Date().toISOString(),
    }

    if (existing) {
      const { data, error } = await context.supabase
        .from(ATTENDANCE_TABLE)
        .update(values)
        .eq('id', existing.id)
        .eq('store_id', context.storeId)
        .eq('branch_id', input.branchId)
        .select('id')
        .maybeSingle()

      if (error || !data) {
        console.error('[EmployeePunch] Check-in update failed:', error?.code)
        throw new Error('تعذر تسجيل حضور الموظف')
      }

      revalidatePath('/employees')

      return {
        success: true,
        action: 'check_in' as const,
        id: data.id,
        timestamp,
      }
    }

    const { data, error } = await context.supabase
      .from(ATTENDANCE_TABLE)
      .insert({
        store_id: context.storeId,
        branch_id: input.branchId,
        employee_id: input.employeeId,
        work_date: input.workDate,
        ...values,
        created_by: context.user.id,
      })
      .select('id')
      .single()

    if (error || !data) {
      console.error('[EmployeePunch] Check-in insert failed:', error?.code)

      if (error?.code === '23505') {
        throw new Error('تم تسجيل حضور الموظف بالفعل اليوم')
      }

      throw new Error('تعذر تسجيل الحضور. حاول مرة أخرى')
    }

    revalidatePath('/employees')

    return {
      success: true,
      action: 'check_in' as const,
      id: data.id,
      timestamp,
    }
  }

  if (!existing || !existing.check_in_at) {
    throw new Error('يجب تسجيل حضور الموظف أولًا قبل تسجيل الانصراف')
  }

  if (existing.check_out_at) {
    throw new Error('تم تسجيل انصراف الموظف بالفعل اليوم')
  }

  if (
    new Date(timestamp).getTime() <
    new Date(existing.check_in_at).getTime()
  ) {
    throw new Error('وقت الانصراف لا يمكن أن يسبق وقت الحضور')
  }

  const { data, error } = await context.supabase
    .from(ATTENDANCE_TABLE)
    .update({
      check_out_at: timestamp,
      change_reason: 'تسجيل انصراف الموظف',
      updated_by: context.user.id,
      updated_at: new Date().toISOString(),
    })
    .eq('id', existing.id)
    .eq('store_id', context.storeId)
    .eq('branch_id', input.branchId)
    .is('check_out_at', null)
    .select('id')
    .maybeSingle()

  if (error || !data) {
    console.error('[EmployeePunch] Check-out update failed:', error?.code)
    throw new Error('تعذر تسجيل الانصراف. ربما تم تسجيله بالفعل')
  }

  revalidatePath('/employees')

  return {
    success: true,
    action: 'check_out' as const,
    id: data.id,
    timestamp,
  }
}

export async function saveMonthlyEmployeeAttendance(
  input: SaveMonthlyAttendanceInput
) {
  const context = await requireRedaContext([
    'owner',
    'admin',
    'manager',
  ])

  const values = validateAttendanceInput(input)

  await requireRedaBranch(input.branchId)

  await getAssignedEmployee(
    context.supabase,
    context.storeId,
    input.employeeId,
    input.branchId
  )

  const { data: existing, error: existingError } =
    await context.supabase
      .from(ATTENDANCE_TABLE)
      .select('id, branch_id')
      .eq('store_id', context.storeId)
      .eq('employee_id', input.employeeId)
      .eq('work_date', input.workDate)
      .maybeSingle()

  if (existingError) {
    console.error(
      '[MonthlyAttendance] Existing record lookup failed:',
      existingError.code
    )
    throw new Error('تعذر التحقق من سجل حضور الموظف لهذا اليوم')
  }

  if (existing && existing.branch_id !== input.branchId) {
    throw new Error(
      'تم تسجيل حضور الموظف اليوم في فرع آخر. لا يمكن تسجيله مرة ثانية في فرع مختلف'
    )
  }

  const suppliedReason = input.changeReason?.trim() || ''

  if (existing && suppliedReason.length < 3) {
    throw new Error('سبب تعديل اليوم السابق مطلوب')
  }

  const changeReason = suppliedReason || 'تسجيل أولي للحضور'
  const now = new Date().toISOString()

  const updateValues = {
    check_in_at: values.checkInAt,
    check_out_at: values.checkOutAt,
    status: input.status,
    notes: values.notes,
    change_reason: changeReason,
    updated_by: context.user.id,
    updated_at: now,
  }

  if (existing) {
    const { data, error } = await context.supabase
      .from(ATTENDANCE_TABLE)
      .update(updateValues)
      .eq('id', existing.id)
      .eq('store_id', context.storeId)
      .eq('branch_id', input.branchId)
      .select('id')
      .maybeSingle()

    if (error || !data) {
      console.error(
        '[MonthlyAttendance] Update failed:',
        error?.code
      )
      throw new Error(
        'تعذر تعديل سجل الحضور. تأكد من صلاحيات الفرع'
      )
    }

    revalidatePath('/employees')

    return {
      success: true,
      action: 'updated' as const,
      id: data.id,
    }
  }

  const { data, error } = await context.supabase
    .from(ATTENDANCE_TABLE)
    .insert({
      store_id: context.storeId,
      branch_id: input.branchId,
      employee_id: input.employeeId,
      work_date: input.workDate,
      ...updateValues,
      created_by: context.user.id,
    })
    .select('id')
    .single()

  if (error || !data) {
    console.error(
      '[MonthlyAttendance] Insert failed:',
      error?.code
    )

    if (error?.code === '23505') {
      throw new Error(
        'تم تسجيل حضور هذا الموظف بالفعل في هذا اليوم، حتى لو كان التسجيل في فرع آخر'
      )
    }

    throw new Error(
      'تعذر تسجيل الحضور. تأكد من صلاحيات الفرع وتعيين الموظف'
    )
  }

  revalidatePath('/employees')

  return {
    success: true,
    action: 'created' as const,
    id: data.id,
  }
}
