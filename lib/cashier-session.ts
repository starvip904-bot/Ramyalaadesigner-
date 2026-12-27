
import 'server-only'

import { createHash } from 'node:crypto'
import { cookies } from 'next/headers'

import { createAdminClient } from '@/lib/supabase/admin'

const CASHIER_SESSION_COOKIE = 'dokkan_cashier_session'
const SESSION_SECONDS = 12 * 60 * 60

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const TOKEN_PATTERN = /^[0-9a-f]{64}$/

export type CashierSession = {
  storeId: string
  employeeId: string
  branchId: string
  token: string
  tokenHash: string
}

function hashCashierSessionToken(token: string) {
  return createHash('sha256')
    .update(token)
    .digest('hex')
}

function parseCashierSession(
  value: string | undefined
): CashierSession | null {
  if (!value) return null

  const parts = value.split('|')

  if (parts.length !== 5 || parts[0] !== 'v1') {
    return null
  }

  const [, storeId, employeeId, branchId, token] = parts

  if (
    !UUID_PATTERN.test(storeId) ||
    !UUID_PATTERN.test(employeeId) ||
    !UUID_PATTERN.test(branchId) ||
    !TOKEN_PATTERN.test(token)
  ) {
    return null
  }

  return {
    storeId,
    employeeId,
    branchId,
    token,
    tokenHash: hashCashierSessionToken(token),
  }
}

export function getCashierSessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: SESSION_SECONDS,
  }
}

export async function saveCashierSessionCookie(input: {
  storeId: string
  employeeId: string
  branchId: string
  token: string
}) {
  const cookieStore = await cookies()

  cookieStore.set(
    CASHIER_SESSION_COOKIE,
    [
      'v1',
      input.storeId,
      input.employeeId,
      input.branchId,
      input.token,
    ].join('|'),
    getCashierSessionCookieOptions()
  )
}

export async function clearCashierSessionCookie() {
  const cookieStore = await cookies()
  cookieStore.delete(CASHIER_SESSION_COOKIE)
}

/**
 * قراءة جلسة الكاشير والتحقق منها في قاعدة البيانات.
 * لا تعتمد على تسجيل دخول المالك في Supabase Auth.
 */
export async function readCashierSession(): Promise<CashierSession | null> {
  const cookieStore = await cookies()

  const session = parseCashierSession(
    cookieStore.get(CASHIER_SESSION_COOKIE)?.value
  )

  if (!session) {
    return null
  }

  try {
    const supabase = createAdminClient()

    const { data, error } = await supabase.rpc(
      'dokkan_cashier_validate_session',
      {
        p_store_id: session.storeId,
        p_employee_id: session.employeeId,
        p_branch_id: session.branchId,
        p_token_hash: session.tokenHash,
      }
    )

    if (error || data !== true) {
      await clearCashierSessionCookie()
      return null
    }

    return session
  } catch (error) {
    console.error(
      '[Cashier Session] Validation failed:',
      error instanceof Error ? error.message : 'UNKNOWN_ERROR'
    )

    await clearCashierSessionCookie()
    return null
  }
}

export async function requireCashierSession() {
  const session = await readCashierSession()

  if (!session) {
    throw new Error('CASHIER_SESSION_REQUIRED')
  }

  return session
}
