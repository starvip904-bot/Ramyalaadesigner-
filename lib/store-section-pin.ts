
import 'server-only'

import { createHash, randomBytes } from 'node:crypto'
import { cookies } from 'next/headers'
import { requireRedaContext } from '@/lib/reda-scope'

const PIN_COOKIE_NAME = 'dokkan_section_pin_session'
const OWNER_PIN_COOKIE_NAME = 'dokkan_owner_pin_session'
const INVENTORY_PIN_COOKIE_NAME = 'dokkan_inventory_pin_session'

const PIN_SESSION_SECONDS = 8 * 60 * 60

export type StorePinType = 'owner' | 'inventory'

type StorePinContext = Awaited<
  ReturnType<typeof requireRedaContext>
>

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function isValidPin(pin: string): boolean {
  return /^\d{4,8}$/.test(pin)
}

function getTypedPinCookieName(
  pinType: StorePinType
): string {
  return pinType === 'owner'
    ? OWNER_PIN_COOKIE_NAME
    : INVENTORY_PIN_COOKIE_NAME
}

function cookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: PIN_SESSION_SECONDS,
  }
}

/**
 * دعم مؤقت لنظام PIN القديم أثناء نقل جميع أجزاء التطبيق.
 */
export async function verifyStoreSectionPin(
  pin: string
): Promise<boolean> {
  if (!isValidPin(pin)) return false

  const context = await requireRedaContext()
  const token = randomBytes(32).toString('hex')
  const tokenHash = hashToken(token)

  const { data, error } = await context.supabase.rpc(
    'dokkan_verify_store_section_pin',
    {
      p_pin: pin,
      p_token_hash: tokenHash,
    }
  )

  if (error) {
    throw new Error('STORE_SECTION_PIN_VERIFICATION_FAILED')
  }

  if (data !== true) return false

  const cookieStore = await cookies()

  cookieStore.set(
    PIN_COOKIE_NAME,
    token,
    cookieOptions()
  )

  return true
}

/**
 * التحقق من جلسة PIN القديمة.
 * ستظل موجودة مؤقتًا حتى ننقل جميع الاستدعاءات.
 */
export async function requireStoreSectionPin(
  context: StorePinContext
): Promise<string> {
  const cookieStore = await cookies()
  const token = cookieStore.get(PIN_COOKIE_NAME)?.value

  if (!token) {
    throw new Error('STORE_SECTION_PIN_REQUIRED')
  }

  const tokenHash = hashToken(token)

  const { data, error } = await context.supabase.rpc(
    'dokkan_validate_store_section_pin_session',
    {
      p_store_id: context.storeId,
      p_token_hash: tokenHash,
    }
  )

  if (error || data !== true) {
    throw new Error('STORE_SECTION_PIN_REQUIRED')
  }

  return tokenHash
}

/**
 * التحقق من Owner PIN أو Inventory PIN.
 */
export async function verifyStorePin(
  pin: string,
  pinType: StorePinType
): Promise<boolean> {
  if (!isValidPin(pin)) return false

  const context = await requireRedaContext()
  const token = randomBytes(32).toString('hex')
  const tokenHash = hashToken(token)

  const { data, error } = await context.supabase.rpc(
    'dokkan_verify_store_pin',
    {
      p_pin_type: pinType,
      p_pin: pin,
      p_token_hash: tokenHash,
    }
  )

  if (error) {
    throw new Error('STORE_PIN_VERIFICATION_FAILED')
  }

  if (data !== true) return false

  const cookieStore = await cookies()

  cookieStore.set(
    getTypedPinCookieName(pinType),
    token,
    cookieOptions()
  )

  return true
}

/**
 * التحقق من صلاحية جلسة PIN محددة.
 * لا يمكن لجلسة Owner فتح قسم Inventory والعكس.
 */
export async function requireStorePinSession(
  context: StorePinContext,
  pinType: StorePinType
): Promise<string> {
  const cookieStore = await cookies()

  const token = cookieStore.get(
    getTypedPinCookieName(pinType)
  )?.value

  if (!token) {
    throw new Error('STORE_PIN_REQUIRED')
  }

  const tokenHash = hashToken(token)

  const { data, error } = await context.supabase.rpc(
    'dokkan_validate_store_pin_session',
    {
      p_store_id: context.storeId,
      p_pin_type: pinType,
      p_token_hash: tokenHash,
    }
  )

  if (error || data !== true) {
    cookieStore.delete(getTypedPinCookieName(pinType))
    throw new Error('STORE_PIN_REQUIRED')
  }

  return tokenHash
}

/**
 * تغيير أحد رمزي PIN.
 * قاعدة البيانات تتحقق من أن المستخدم هو مالك المتجر.
 */
export async function setStorePin(
  pin: string,
  pinType: StorePinType
): Promise<boolean> {
  if (!isValidPin(pin)) {
    throw new Error('STORE_PIN_INVALID')
  }

  const context = await requireRedaContext(['owner'])

  const { data, error } = await context.supabase.rpc(
    'dokkan_set_store_pin',
    {
      p_pin_type: pinType,
      p_pin: pin,
    }
  )

  if (error) {
    throw new Error('STORE_PIN_SAVE_FAILED')
  }

  if (data !== true) return false

  const cookieStore = await cookies()

  cookieStore.delete(
    getTypedPinCookieName(pinType)
  )

  return true
}

/**
 * إلغاء جلسة PIN واحدة.
 */
export async function clearStorePinSession(
  pinType: StorePinType
): Promise<void> {
  const cookieStore = await cookies()
  const cookieName = getTypedPinCookieName(pinType)
  const token = cookieStore.get(cookieName)?.value

  if (!token) {
    cookieStore.delete(cookieName)
    return
  }

  try {
    const context = await requireRedaContext()

    await context.supabase.rpc(
      'dokkan_revoke_store_pin_session',
      {
        p_pin_type: pinType,
        p_token_hash: hashToken(token),
      }
    )
  } catch {
    // لا نمنع تسجيل الخروج إذا تعذر إلغاء الجلسة.
  } finally {
    cookieStore.delete(cookieName)
  }
}

/**
 * إلغاء جلستي PIN عند تسجيل الخروج.
 */
export async function clearAllStorePinSessions(): Promise<void> {
  await Promise.all([
    clearStorePinSession('owner'),
    clearStorePinSession('inventory'),
  ])
}

/**
 * وظائف النظام القديم مؤقتًا حتى يتم تحديث الإعدادات.
 */
export async function setStoreSectionPin(
  pin: string
): Promise<boolean> {
  if (!isValidPin(pin)) {
    throw new Error('STORE_SECTION_PIN_INVALID')
  }

  const context = await requireRedaContext(['owner'])

  const { data, error } = await context.supabase.rpc(
    'dokkan_set_store_section_pin',
    {
      p_pin: pin,
    }
  )

  if (error) {
    throw new Error('STORE_SECTION_PIN_SAVE_FAILED')
  }

  if (data !== true) return false

  const cookieStore = await cookies()
  cookieStore.delete(PIN_COOKIE_NAME)

  return true
}

/**
 * إلغاء جلسة PIN القديمة.
 */
export async function clearStoreSectionPinSession(): Promise<void> {
  const cookieStore = await cookies()
  const token = cookieStore.get(PIN_COOKIE_NAME)?.value

  if (!token) {
    cookieStore.delete(PIN_COOKIE_NAME)
    return
  }

  try {
    const context = await requireRedaContext()

    await context.supabase.rpc(
      'dokkan_revoke_store_section_pin_session',
      {
        p_token_hash: hashToken(token),
      }
    )
  } catch {
    // لا نمنع تسجيل الخروج إذا تعذر إلغاء الجلسة.
  } finally {
    cookieStore.delete(PIN_COOKIE_NAME)
  }
}
