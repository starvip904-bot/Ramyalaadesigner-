'use server'

import { revalidatePath } from 'next/cache'
import { requirePlatformOwner } from '@/lib/tenant-context'

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export type PlatformStoreDetails = {
  store: {
    id: string
    name: string
    phone: string | null
    status: 'active' | 'inactive'
    plan_code: string | null
    subscription_status: string | null
    subscription_started_at: string | null
    subscription_ends_at: string | null
    free_transition_started_at: string | null
    free_transition_ends_at: string | null
    created_at: string
    updated_at: string
  }
  branches: Array<{
    id: string
    name: string
    address: string | null
    status: string
    created_at: string
  }>
  members: Array<{
    id: string
    user_id: string
    role: string
    display_name: string | null
    status: string
    email: string | null
    created_at: string
  }>
  counts: {
    branches: number
    members: number
  }
}

function getSafeError(error: unknown, fallback: string) {
  const message =
    error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string'
      ? error.message
      : ''

  if (message.includes('not authorized')) {
    return 'ليس لديك صلاحية تنفيذ هذه العملية.'
  }

  if (message.includes('store not found')) {
    return 'المتجر المطلوب غير موجود.'
  }

  if (message.includes('reason must')) {
    return 'اكتب سببًا من 5 إلى 500 حرف.'
  }

  if (message.includes('invalid store status')) {
    return 'حالة المتجر المطلوبة غير صحيحة.'
  }

  return fallback
}

export async function getPlatformStoreDetailsAction(
  storeId: string
): Promise<PlatformStoreDetails> {
  const { supabase } = await requirePlatformOwner()

  if (typeof storeId !== 'string' || !UUID_RE.test(storeId)) {
    throw new Error('رقم المتجر غير صحيح.')
  }

  const { data, error } = await supabase.rpc(
    'dokkan_platform_store_details',
    {
      p_store_id: storeId,
    }
  )

  if (error || !data) {
    console.error('[platform-store-details]', {
      code: error?.code,
    })

    throw new Error(
      getSafeError(error, 'تعذر تحميل تفاصيل المتجر.')
    )
  }

  return data as PlatformStoreDetails
}

export async function setPlatformStoreStatusAction(input: {
  storeId: string
  status: 'active' | 'inactive'
  reason: string
}) {
  const { supabase } = await requirePlatformOwner()

  if (!input || typeof input !== 'object') {
    throw new Error('بيانات العملية غير صحيحة.')
  }

  const reason =
    typeof input.reason === 'string'
      ? input.reason.trim()
      : ''

  if (
    typeof input.storeId !== 'string' ||
    !UUID_RE.test(input.storeId) ||
    !['active', 'inactive'].includes(input.status) ||
    reason.length < 5 ||
    reason.length > 500
  ) {
    throw new Error('راجع بيانات العملية وسبب التغيير.')
  }

  const { data, error } = await supabase.rpc(
    'dokkan_platform_set_store_status',
    {
      p_store_id: input.storeId,
      p_status: input.status,
      p_reason: reason,
    }
  )

  if (error) {
    console.error('[platform-store-status]', {
      code: error.code,
    })

    throw new Error(
      getSafeError(error, 'تعذر تغيير حالة المتجر.')
    )
  }

  revalidatePath('/platform')
  revalidatePath(`/platform/stores/${input.storeId}`)

  return {
    ok: true as const,
    changed: Boolean(data?.changed),
    status: data?.status as 'active' | 'inactive',
    message: data?.changed
      ? 'تم تحديث حالة المتجر وتسجيل العملية.'
      : 'المتجر بالفعل على الحالة المطلوبة.',
  }
}