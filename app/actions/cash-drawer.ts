'use server'

import { revalidatePath } from 'next/cache'
import {
  requireRedaContext,
  requireRedaBranch,
} from '@/lib/reda-scope'
import {
  getCairoBusinessDate,
  getCashDrawerSnapshotData,
} from '@/lib/cash-drawer-repository'

type CashDrawerActionResult =
  | {
      ok: true
      message: string
      snapshot?: Awaited<
        ReturnType<typeof getCashDrawerSnapshotData>
      >
    }
  | {
      ok: false
      message: string
    }

function parsePositiveOrZeroAmount(value: unknown): number | null {
  const amount = Number(value)

  if (
    !Number.isFinite(amount) ||
    amount < 0 ||
    amount > 999999999999
  ) {
    return null
  }

  return Math.round(amount * 100) / 100
}

function parsePositiveAmount(value: unknown): number | null {
  const amount = Number(value)

  if (
    !Number.isFinite(amount) ||
    amount < 0 ||
    amount > 999999999999
  ) {
    return null
  }

  return Math.round(amount * 100) / 100
}

function isValidBusinessDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false
  }

  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

export async function getCashDrawerSnapshot(
  branchId: string
): Promise<CashDrawerActionResult> {
  try {
    await requireRedaContext(['owner', 'manager'])

    if (!branchId) {
      return {
        ok: false,
        message: 'اختر الفرع أولاً.',
      }
    }

    const snapshot = await getCashDrawerSnapshotData(branchId)

    return {
      ok: true,
      message: 'تم تحديث بيانات الدرج.',
      snapshot,
    }
  } catch (error) {
    console.error('[CashDrawer] Snapshot action failed:', error)

    return {
      ok: false,
      message: 'تعذر تحميل بيانات درج النقدية.',
    }
  }
}

export async function openCashDay(input: {
  branchId: string
  openingBalance?: number | string
}): Promise<CashDrawerActionResult> {
  try {
    const context = await requireRedaContext([
      'owner',
      'manager',
    ])

    if (!input.branchId) {
      return {
        ok: false,
        message: 'اختر الفرع أولاً.',
      }
    }

    await requireRedaBranch(input.branchId)

    const businessDate = getCairoBusinessDate()

    const { data: previousDay, error: previousError } =
      await context.supabase
        .from('dokkan_cash_closings')
        .select('business_date, status')
        .eq('store_id', context.storeId)
        .eq('branch_id', input.branchId)
        .lt('business_date', businessDate)
        .order('business_date', { ascending: false })
        .limit(1)
        .maybeSingle()

    if (previousError) {
      console.error(
        '[CashDrawer] Previous day check failed:',
        previousError
      )

      return {
        ok: false,
        message: 'تعذر التحقق من إغلاق اليوم السابق.',
      }
    }

    let openingBalance: number | null = null

    if (!previousDay) {
      openingBalance = parsePositiveOrZeroAmount(
        input.openingBalance
      )

      if (openingBalance === null) {
        return {
          ok: false,
          message: 'أدخل رصيد الدرج الافتتاحي بشكل صحيح.',
        }
      }
    }

    const { error } = await context.supabase.rpc(
      'dokkan_open_cash_day',
      {
        p_store_id: context.storeId,
        p_branch_id: input.branchId,
        p_business_date: businessDate,
        p_opening_balance: openingBalance,
        p_timezone_name: 'Africa/Cairo',
      }
    )

    if (error) {
      console.error('[CashDrawer] Open day failed:', {
        code: error.code,
        message: error.message,
      })

      return {
        ok: false,
        message:
          'تعذر فتح يوم العمل. تأكد من إغلاق اليوم السابق وعدم وجود يوم مفتوح بالفعل.',
      }
    }

    revalidatePath('/cash-drawer')
    revalidatePath('/dashboard')

    const snapshot = await getCashDrawerSnapshotData(
      input.branchId
    )

    return {
      ok: true,
      message: 'تم فتح درج النقدية بنجاح.',
      snapshot,
    }
  } catch (error) {
    console.error('[CashDrawer] Open action failed:', error)

    return {
      ok: false,
      message: 'ليس لديك صلاحية فتح درج النقدية أو تعذر تنفيذ العملية.',
    }
  }
}

export async function closeCashDay(input: {
  branchId: string
  actualBalance: number | string
  businessDate?: string
}): Promise<CashDrawerActionResult> {
  try {
    const context = await requireRedaContext([
      'owner',
      'manager',
    ])

    if (!input.branchId) {
      return {
        ok: false,
        message: 'اختر الفرع أولاً.',
      }
    }

    await requireRedaBranch(input.branchId)

    const actualBalance = parsePositiveAmount(
      input.actualBalance
    )

    if (actualBalance === null) {
      return {
        ok: false,
        message: 'أدخل الرصيد الفعلي الموجود في الدرج بشكل صحيح.',
      }
    }

    const currentBusinessDate = getCairoBusinessDate()
    const businessDate = input.businessDate || currentBusinessDate

    if (!isValidBusinessDate(businessDate)) {
      return {
        ok: false,
        message: 'تاريخ يومية النقدية غير صحيح.',
      }
    }

    if (businessDate > currentBusinessDate) {
      return {
        ok: false,
        message: 'لا يمكن إغلاق يومية بتاريخ مستقبلي.',
      }
    }

    const { error } = await context.supabase.rpc(
      'dokkan_close_cash_day',
      {
        p_store_id: context.storeId,
        p_branch_id: input.branchId,
        p_business_date: businessDate,
        p_actual_balance: actualBalance,
      }
    )

    if (error) {
      console.error('[CashDrawer] Close day failed:', {
        code: error.code,
        message: error.message,
      })

      return {
        ok: false,
        message:
          'تعذر إغلاق اليوم. تأكد من وجود يوم مفتوح ومن صحة الرصيد الفعلي.',
      }
    }

    revalidatePath('/cash-drawer')
    revalidatePath('/dashboard')
    revalidatePath('/reports')

    const snapshot = await getCashDrawerSnapshotData(
      input.branchId
    )

    return {
      ok: true,
      message: 'تم إغلاق اليوم وحفظ نتيجة المطابقة.',
      snapshot,
    }
  } catch (error) {
    console.error('[CashDrawer] Close action failed:', error)

    return {
      ok: false,
      message: 'ليس لديك صلاحية إغلاق درج النقدية أو تعذر تنفيذ العملية.',
    }
  }
}