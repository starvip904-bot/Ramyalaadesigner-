import 'server-only'

import { createHash } from 'node:crypto'
import { cookies } from 'next/headers'

const EMPLOYEE_SESSION_COOKIE = 'dokkan_employee_session'

const SESSION_SECONDS = 12 * 60 * 60

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const TOKEN_PATTERN = /^[0-9a-f]{64}$/

const PERMISSION_PATTERN = /^[a-z][a-z0-9_]{1,63}$/

type EmployeeSessionData = {
  employeeId: string
  branchId: string
  token: string
}

type EmployeePermissionContext = {
  supabase: {
    rpc: (
      functionName: string,
      args: Record<string, unknown>
    ) => PromiseLike<{
      data: unknown
      error: unknown
    }>
  }
  storeId: string
}

function hashEmployeeSessionToken(token: string): string {
  return createHash('sha256')
    .update(token)
    .digest('hex')
}

function parseEmployeeSession(
  value: string | undefined
): EmployeeSessionData | null {
  if (!value) return null

  const parts = value.split('|')

  if (parts.length !== 4 || parts[0] !== 'v1') {
    return null
  }

  const [, employeeId, branchId, token] = parts

  if (
    !UUID_PATTERN.test(employeeId) ||
    !UUID_PATTERN.test(branchId) ||
    !TOKEN_PATTERN.test(token)
  ) {
    return null
  }

  return {
    employeeId,
    branchId,
    token,
  }
}

export function getEmployeeSessionCookieName() {
  return EMPLOYEE_SESSION_COOKIE
}

export function getEmployeeSessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: SESSION_SECONDS,
  }
}

/**
 * قراءة بيانات جلسة الموظف من Cookie محمية.
 *
 * لا يتم إرسال رمز الجلسة إلى JavaScript في المتصفح،
 * ولا يتم تخزينه في localStorage.
 */
export async function readEmployeeSession() {
  const cookieStore = await cookies()

  const value = cookieStore.get(
    EMPLOYEE_SESSION_COOKIE
  )?.value

  return parseEmployeeSession(value)
}

/**
 * التحقق من صلاحية الموظف قبل تنفيذ أي عملية.
 *
 * يجب استدعاء الدالة من Server Action أو كود Server فقط.
 * قاعدة البيانات تتحقق من الجلسة والموظف والفرع
 * والمالك أو المدير الذي أصدر الجلسة.
 */
export async function requireEmployeePermission(
  context: EmployeePermissionContext,
  permissionKey: string,
  expectedBranchId?: string
) {
  if (
    !context?.storeId ||
    !permissionKey ||
    !PERMISSION_PATTERN.test(permissionKey)
  ) {
    throw new Error('EMPLOYEE_PERMISSION_DENIED')
  }

  const session = await readEmployeeSession()

  if (!session) {
    throw new Error('EMPLOYEE_SESSION_REQUIRED')
  }

  if (
    expectedBranchId &&
    expectedBranchId !== session.branchId
  ) {
    throw new Error('EMPLOYEE_BRANCH_ACCESS_DENIED')
  }

  const tokenHash = hashEmployeeSessionToken(
    session.token
  )

  const { data, error } = await context.supabase.rpc(
    'dokkan_employee_check_permission',
    {
      p_store_id: context.storeId,
      p_employee_id: session.employeeId,
      p_branch_id: session.branchId,
      p_permission_key: permissionKey,
      p_token_hash: tokenHash,
    }
  )

  if (error || data !== true) {
    throw new Error('EMPLOYEE_PERMISSION_DENIED')
  }

  return {
    employeeId: session.employeeId,
    branchId: session.branchId,
  }
}

/**
 * حذف جلسة الموظف من الجهاز الحالي.
 */
export async function clearEmployeeSessionCookie() {
  const cookieStore = await cookies()

  cookieStore.delete(EMPLOYEE_SESSION_COOKIE)
}

/**
 * إعداد Cookie بعد نجاح إنشاء الجلسة في قاعدة البيانات.
 */
export async function saveEmployeeSessionCookie(input: {
  employeeId: string
  branchId: string
  token: string
}) {
  const cookieStore = await cookies()

  cookieStore.set(
    EMPLOYEE_SESSION_COOKIE,
    [
      'v1',
      input.employeeId,
      input.branchId,
      input.token,
    ].join('|'),
    getEmployeeSessionCookieOptions()
  )
}