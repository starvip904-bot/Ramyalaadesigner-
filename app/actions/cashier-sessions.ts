
'use server'

import {
  createHash,
  randomBytes,
} from 'node:crypto'

import { createAdminClient } from '@/lib/supabase/admin'

import {
  clearCashierSessionCookie,
  readCashierSession,
  saveCashierSessionCookie,
} from '@/lib/cashier-session'

const STORE_CODE_PATTERN = /^[A-F0-9]{10}$/
const PIN_PATTERN = /^\d{6,12}$/

const SESSION_SECONDS = 12 * 60 * 60

function hashToken(token: string) {
  return createHash('sha256')
    .update(token)
    .digest('hex')
}

/**
 * دخول الكاشير بكود المتجر ورمز PIN الخاص به.
 * قاعدة البيانات تتأكد أن الكاشير نشط ومخصص لفرع واحد فقط.
 */
export async function startCashierSession(input: {
  storeCode: string
  pin: string
}) {
  if (!input || typeof input !== 'object') {
    throw new Error('بيانات تسجيل الدخول غير صحيحة')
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
    'dokkan_cashier_login',
    {
      p_store_code: storeCode,
      p_pin: pin,
      p_token_hash: tokenHash,
      p_expires_at: expiresAt,
    }
  )

  if (error) {
    console.error(
      '[Cashier Login] Login failed:',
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
    !row.employee_id ||
    !row.branch_id
  ) {
    throw new Error(
      'تعذر تسجيل الدخول. تأكد من أن الكاشير نشط ومخصص لفرع واحد.'
    )
  }

  await saveCashierSessionCookie({
    storeId: row.store_id,
    employeeId: row.employee_id,
    branchId: row.branch_id,
    token: rawToken,
  })

  return {
    success: true,
    cashierName: row.employee_name ?? 'الكاشير',
    branchName: row.branch_name ?? '',
  }
}

/**
 * إنهاء جلسة الكاشير وإلغاؤها في قاعدة البيانات.
 */
export async function endCashierSession() {
  try {
    const session = await readCashierSession()

    if (session) {
      const supabase = createAdminClient()

      const { error } = await supabase.rpc(
        'dokkan_cashier_end_session',
        {
          p_token_hash: session.tokenHash,
        }
      )

      if (error) {
        console.error(
          '[Cashier Logout] Session revocation failed:',
          error.code
        )

        throw new Error(
          'تعذر إنهاء جلسة الكاشير من قاعدة البيانات'
        )
      }
    }
  } finally {
    await clearCashierSessionCookie()
  }

  return {
    success: true,
  }
}
