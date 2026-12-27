import 'server-only'

import { createHash } from 'node:crypto'
import { cookies } from 'next/headers'

import { createAdminClient } from '@/lib/supabase/admin'

const MANAGER_SESSION_COOKIE = 'dokkan_manager_session'
const SESSION_SECONDS = 12 * 60 * 60

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const TOKEN_PATTERN = /^[0-9a-f]{64}$/

export type ManagerSession = {
  storeId: string
  managerEmployeeId: string
  token: string
  tokenHash: string
}

function hashManagerSessionToken(token: string) {
  return createHash('sha256')
    .update(token)
    .digest('hex')
}

function parseManagerSession(
  value: string | undefined
): ManagerSession | null {
  if (!value) return null

  const parts = value.split('|')

  if (parts.length !== 4 || parts[0] !== 'v1') {
    return null
  }

  const [, storeId, managerEmployeeId, token] = parts

  if (
    !UUID_PATTERN.test(storeId) ||
    !UUID_PATTERN.test(managerEmployeeId) ||
    !TOKEN_PATTERN.test(token)
  ) {
    return null
  }

  return {
    storeId,
    managerEmployeeId,
    token,
    tokenHash: hashManagerSessionToken(token),
  }
}

export function getManagerSessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: SESSION_SECONDS,
  }
}

export async function saveManagerSessionCookie(input: {
  storeId: string
  managerEmployeeId: string
  token: string
}) {
  const cookieStore = await cookies()

  cookieStore.set(
    MANAGER_SESSION_COOKIE,
    [
      'v1',
      input.storeId,
      input.managerEmployeeId,
      input.token,
    ].join('|'),
    getManagerSessionCookieOptions()
  )
}

export async function clearManagerSessionCookie() {
  const cookieStore = await cookies()

  cookieStore.delete(MANAGER_SESSION_COOKIE)
}

/**
 * قراءة جلسة المدير والتحقق منها في قاعدة البيانات.
 *
 * لا تعتمد هذه الجلسة على تسجيل دخول المالك في Supabase Auth.
 * مفتاح الخدمة يُستخدم داخل الخادم فقط.
 */
export async function readManagerSession(): Promise<ManagerSession | null> {
  const cookieStore = await cookies()

  const session = parseManagerSession(
    cookieStore.get(MANAGER_SESSION_COOKIE)?.value
  )

  if (!session) {
    return null
  }

  try {
    const supabase = createAdminClient()

    const { data, error } = await supabase.rpc(
      'dokkan_manager_validate_session',
      {
        p_store_id: session.storeId,
        p_manager_employee_id: session.managerEmployeeId,
        p_token_hash: session.tokenHash,
      }
    )

    if (error || data !== true) {
      await clearManagerSessionCookie()
      return null
    }

    return session
  } catch (error) {
    console.error(
      '[Manager Session] Validation failed:',
      error instanceof Error ? error.message : 'UNKNOWN_ERROR'
    )

    await clearManagerSessionCookie()

    return null
  }
}

export async function requireManagerSession() {
  const session = await readManagerSession()

  if (!session) {
    throw new Error('MANAGER_SESSION_REQUIRED')
  }

  return session
}