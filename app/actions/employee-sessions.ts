'use server'

import { createHash, randomBytes } from 'node:crypto'
import { revalidatePath } from 'next/cache'

import {
  requireRedaBranch,
  requireRedaContext,
} from '@/lib/reda-scope'

import {
  clearEmployeeSessionCookie,
  saveEmployeeSessionCookie,
} from '@/lib/employee-session'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const PIN_PATTERN = /^\d{6,12}$/

const SESSION_SECONDS = 12 * 60 * 60

function validateEmployeeId(employeeId: string) {
  if (
    typeof employeeId !== 'string' ||
    !UUID_PATTERN.test(employeeId)
  ) {
    throw new Error('EMPLOYEE_ID_INVALID')
  }
}

function validateBranchId(branchId: string) {
  if (
    typeof branchId !== 'string' ||
    !UUID_PATTERN.test(branchId)
  ) {
    throw new Error('EMPLOYEE_BRANCH_INVALID')
  }
}

function validatePin(pin: string) {
  if (
    typeof pin !== 'string' ||
    !PIN_PATTERN.test(pin)
  ) {
    throw new Error('EMPLOYEE_PIN_INVALID')
  }
}

/**
 * تعيين أو تغيير PIN الموظف.
 *
 * المسموح لهم: مالك المتجر أو الأدمن.
 * لا يتم إنشاء حساب دخول أو بريد إلكتروني للموظف.
 */
export async function setEmployeePin(
  employeeId: string,
  pin: string
) {
  const context = await requireRedaContext([
    'owner',
    'admin',
  ])

  validateEmployeeId(employeeId)
  validatePin(pin)

  const { error } = await context.supabase.rpc(
    'dokkan_employee_set_pin',
    {
      p_store_id: context.storeId,
      p_employee_id: employeeId,
      p_pin: pin,
    }
  )

  if (error) {
    console.error(
      '[Employee Sessions] PIN update failed:',
      error.code
    )

    throw new Error('تعذر حفظ رمز PIN للموظف')
  }

  revalidatePath('/employees')

  return {
    success: true,
  }
}

/**
 * بدء جلسة موظف.
 *
 * المالك أو الأدمن أو المدير يستطيع بدء الجلسة
 * في حدود الفروع المسموح له بها.
 *
 * الرمز العشوائي لا يُرسل للمتصفح داخل نتيجة العملية،
 * بل يُحفظ في Cookie محمية HttpOnly.
 */
export async function startEmployeeSession(input: {
  employeeId: string
  branchId: string
  pin: string
}) {
  const context = await requireRedaContext([
    'owner',
    'admin',
    'manager',
  ])

  if (!input || typeof input !== 'object') {
    throw new Error('EMPLOYEE_SESSION_INPUT_INVALID')
  }

  validateEmployeeId(input.employeeId)
  validateBranchId(input.branchId)
  validatePin(input.pin)

  // التحقق من أن المستخدم الحالي مسموح له بالوصول للفرع.
  await requireRedaBranch(input.branchId)

  // الرمز الأصلي لا يغادر الخادم.
  const rawToken = randomBytes(32).toString('hex')

  // قاعدة البيانات تستقبل SHA-256 فقط.
  const tokenHash = createHash('sha256')
    .update(rawToken)
    .digest('hex')

  const expiresAt = new Date(
    Date.now() + SESSION_SECONDS * 1000
  ).toISOString()

  const { data: sessionId, error } =
    await context.supabase.rpc(
      'dokkan_employee_create_session',
      {
        p_store_id: context.storeId,
        p_employee_id: input.employeeId,
        p_branch_id: input.branchId,
        p_pin: input.pin,
        p_token_hash: tokenHash,
        p_expires_at: expiresAt,
      }
    )

  if (error || !sessionId) {
    console.error(
      '[Employee Sessions] Session creation failed:',
      error?.code
    )

    throw new Error(
      'تعذر بدء جلسة الموظف. راجع رمز PIN والفرع وحالة الموظف.'
    )
  }

  await saveEmployeeSessionCookie({
    employeeId: input.employeeId,
    branchId: input.branchId,
    token: rawToken,
  })

  return {
    success: true,
  }
}

/**
 * تسجيل خروج الموظف من الجهاز الحالي.
 */
export async function endEmployeeSession() {
  await clearEmployeeSessionCookie()

  return {
    success: true,
  }
}