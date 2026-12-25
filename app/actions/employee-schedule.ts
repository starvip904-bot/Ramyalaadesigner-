'use server'

import { revalidatePath } from 'next/cache'
import { requireRedaContext } from '@/lib/reda-scope'

type BreakMode = 'none' | 'fixed' | 'variable'

export type EmployeeWeeklyShiftInput = {
  weekday: number
  shiftNumber: 1 | 2
  startsAt: string
  endsAt: string
  graceMinutes: number
  breakMode: BreakMode
  fixedBreakMinutes: number
  isActive: boolean
}

type SaveEmployeeWeeklyScheduleInput = {
  employeeId: string
  branchId: string
  shifts: EmployeeWeeklyShiftInput[]
  changeReason: string
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function validateUuid(value: string, label: string) {
  if (!UUID_PATTERN.test(value || '')) {
    throw new Error(`${label} غير صحيح`)
  }
}

function normalizeTime(value: string) {
  const time = value?.trim()

  if (/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return `${time}:00`
  }

  if (/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(time)) {
    return time
  }

  throw new Error('وقت الوردية غير صحيح')
}

function validateSchedule(input: SaveEmployeeWeeklyScheduleInput) {
  validateUuid(input.employeeId, 'معرف الموظف')
  validateUuid(input.branchId, 'معرف الفرع')

  const reason = input.changeReason?.trim()

  if (!reason || reason.length < 3) {
    throw new Error('اكتب سبب حفظ أو تعديل جدول الورديات')
  }

  if (reason.length > 500) {
    throw new Error('سبب التعديل أطول من المسموح')
  }

  if (!Array.isArray(input.shifts) || input.shifts.length > 14) {
    throw new Error('عدد الورديات المرسلة غير صحيح')
  }

  const seenSlots = new Set<string>()

  const shifts = input.shifts.map((shift) => {
    if (
      !Number.isInteger(shift.weekday) ||
      shift.weekday < 0 ||
      shift.weekday > 6
    ) {
      throw new Error('يوم الأسبوع غير صحيح')
    }

    if (![1, 2].includes(shift.shiftNumber)) {
      throw new Error('رقم الوردية غير صحيح')
    }

    const slot = `${shift.weekday}-${shift.shiftNumber}`

    if (seenSlots.has(slot)) {
      throw new Error('يوجد تكرار في إحدى ورديات اليوم')
    }

    seenSlots.add(slot)

    const startsAt = normalizeTime(shift.startsAt)
    const endsAt = normalizeTime(shift.endsAt)

    if (shift.isActive && startsAt === endsAt) {
      throw new Error('بداية الوردية ونهايتها لا يمكن أن تكونا متطابقتين')
    }

    if (
      !Number.isInteger(shift.graceMinutes) ||
      shift.graceMinutes < 0 ||
      shift.graceMinutes > 240
    ) {
      throw new Error('فترة السماح يجب أن تكون بين صفر و240 دقيقة')
    }

    if (
      !Number.isInteger(shift.fixedBreakMinutes) ||
      shift.fixedBreakMinutes < 0 ||
      shift.fixedBreakMinutes > 600
    ) {
      throw new Error('مدة الاستراحة غير صحيحة')
    }

    if (!['none', 'fixed', 'variable'].includes(shift.breakMode)) {
      throw new Error('نوع الاستراحة غير صحيح')
    }

    if (
      shift.breakMode === 'none' &&
      shift.fixedBreakMinutes !== 0
    ) {
      throw new Error('لا يمكن تحديد مدة استراحة عند اختيار بدون استراحة')
    }

    if (
      shift.breakMode === 'fixed' &&
      shift.fixedBreakMinutes <= 0
    ) {
      throw new Error('يجب تحديد مدة الاستراحة الثابتة')
    }

    return {
      weekday: shift.weekday,
      shift_number: shift.shiftNumber,
      starts_at: startsAt,
      ends_at: endsAt,
      grace_minutes: shift.graceMinutes,
      break_mode: shift.breakMode,
      fixed_break_minutes: shift.fixedBreakMinutes,
      is_active: shift.isActive,
    }
  })

  if (!shifts.some((shift) => shift.is_active)) {
    throw new Error('فعّل وردية واحدة على الأقل قبل الحفظ')
  }

  return {
    shifts,
    reason,
  }
}

export async function getEmployeeWeeklyShifts(
  employeeId: string,
  branchId: string
) {
  validateUuid(employeeId, 'معرف الموظف')
  validateUuid(branchId, 'معرف الفرع')

  const context = await requireRedaContext([
    'owner',
    'admin',
    'manager',
  ])

  const { data, error } = await context.supabase
    .from('dokkan_employee_weekly_shifts')
    .select(`
      id,
      employee_id,
      branch_id,
      weekday,
      shift_number,
      starts_at,
      ends_at,
      grace_minutes,
      break_mode,
      fixed_break_minutes,
      is_active,
      change_reason,
      created_at,
      updated_at
    `)
    .eq('store_id', context.storeId)
    .eq('employee_id', employeeId)
    .eq('branch_id', branchId)
    .order('weekday', { ascending: true })
    .order('shift_number', { ascending: true })

  if (error) {
    console.error('[EmployeeSchedule] Load failed:', error.code)
    throw new Error('تعذر تحميل جدول الورديات')
  }

  return data ?? []
}

export async function saveEmployeeWeeklySchedule(
  input: SaveEmployeeWeeklyScheduleInput
) {
  validateUuid(input.employeeId, 'معرف الموظف')
  validateUuid(input.branchId, 'معرف الفرع')

  const context = await requireRedaContext([
    'owner',
    'admin',
    'manager',
  ])

  const validated = validateSchedule(input)

  const { data, error } = await context.supabase.rpc(
    'dokkan_save_employee_weekly_schedule',
    {
      p_store_id: context.storeId,
      p_employee_id: input.employeeId,
      p_branch_id: input.branchId,
      p_shifts: validated.shifts,
      p_change_reason: validated.reason,
    }
  )

  if (error) {
    console.error('[EmployeeSchedule] Save failed:', error.code)
    throw new Error(
      error.message || 'تعذر حفظ جدول الورديات'
    )
  }

  revalidatePath('/employees')

  return data
}