'use server'

import {
  createHash,
  randomBytes,
} from 'node:crypto'

import { createAdminClient } from '@/lib/supabase/admin'

import {
  clearManagerSessionCookie,
  readManagerSession,
  saveManagerSessionCookie,
} from '@/lib/manager-session'

const STORE_CODE_PATTERN = /^[A-F0-9]{10}$/
const PIN_PATTERN = /^\d{6,12}$/

const SESSION_SECONDS = 12 * 60 * 60

function hashToken(token: string) {
  return createHash('sha256')
    .update(token)
    .digest('hex')
}

/**
 * تسجيل دخول المدير باستخدام كود المتجر وPIN.
 *
 * لا يحتاج المدير إلى بريد إلكتروني أو كلمة مرور.
 * رمز الجلسة الأصلي يُحفظ في Cookie HttpOnly فقط.
 */
export async function startManagerSession(input: {
  storeCode: string
  pin: string
}) {
  if (!input || typeof input !== 'object') {
    throw new Error('MANAGER_LOGIN_INPUT_INVALID')
  }

  const storeCode =
    typeof input.storeCode === 'string'
      ? input.storeCode.trim().toUpperCase()
      : ''

  const pin =
    typeof input.pin === 'string'
      ? input.pin.trim()
      : ''

  if (!STORE_CODE_PATTERN.test(storeCode)) {
    throw new Error('كود المتجر غير صحيح')
  }

  if (!PIN_PATTERN.test(pin)) {
    throw new Error('رمز PIN يجب أن يتكون من 6 إلى 12 رقمًا')
  }

  const rawToken = randomBytes(32).toString('hex')
  const tokenHash = hashToken(rawToken)

  const expiresAt = new Date(
    Date.now() + SESSION_SECONDS * 1000
  ).toISOString()

  const supabase = createAdminClient()

  const { data, error } = await supabase.rpc(
    'dokkan_manager_login',
    {
      p_store_code: storeCode,
      p_pin: pin,
      p_token_hash: tokenHash,
      p_expires_at: expiresAt,
    }
  )

  if (error) {
    console.error(
      '[Manager Login] Login failed:',
      error.code
    )

    throw new Error(
      'تعذر تسجيل الدخول. راجع كود المتجر ورمز PIN.'
    )
  }

  const row = Array.isArray(data)
    ? data[0]
    : data

  if (
    !row ||
    !row.session_id ||
    !row.store_id ||
    !row.manager_employee_id
  ) {
    throw new Error(
      'تعذر تسجيل الدخول. تأكد من بيانات المدير وحالة المتجر.'
    )
  }

  await saveManagerSessionCookie({
    storeId: row.store_id,
    managerEmployeeId: row.manager_employee_id,
    token: rawToken,
  })

  return {
    success: true,
    managerName: row.manager_name ?? 'المدير',
  }
}

/**
 * إنهاء جلسة المدير على الجهاز الحالي.
 */
export async function endManagerSession() {
  try {
    const session = await readManagerSession()

    if (session) {
      const supabase = createAdminClient()

      const { error } = await supabase.rpc(
        'dokkan_manager_end_session',
        {
          p_store_id: session.storeId,
          p_manager_employee_id: session.managerEmployeeId,
          p_token_hash: session.tokenHash,
        }
      )

      if (error) {
        console.error(
          '[Manager Logout] Session revocation failed:',
          error.code
        )

        throw new Error(
          'تعذر إنهاء جلسة المدير من قاعدة البيانات'
        )
      }
    }
  } finally {
    await clearManagerSessionCookie()
  }

  return {
    success: true,
  }
}