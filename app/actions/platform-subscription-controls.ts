
'use server'

import { revalidatePath } from 'next/cache'
import { requirePlatformOwner } from '@/lib/tenant-context'

function validateStoreId(value: string) {
  if (
    typeof value !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  ) {
    throw new Error('معرّف المتجر غير صحيح.')
  }
}

function validateReason(value: string) {
  const reason = typeof value === 'string' ? value.trim() : ''

  if (reason.length < 5 || reason.length > 500) {
    throw new Error('يجب كتابة سبب من 5 إلى 500 حرف.')
  }

  return reason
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

  if (message.includes('already on the Free plan')) {
    return 'هذا المتجر يستخدم الخطة المجانية بالفعل.'
  }

  if (message.includes('only active paid subscriptions')) {
    return 'يمكن تمديد الاشتراكات المدفوعة النشطة فقط.'
  }

  if (message.includes('new end date must be later')) {
    return 'تاريخ الانتهاء الجديد يجب أن يكون بعد التاريخ الحالي.'
  }

  if (message.includes('invalid subscription extension')) {
    return 'تاريخ انتهاء الاشتراك غير صحيح.'
  }

  return fallback
}

function refreshSubscriptionPages() {
  revalidatePath('/platform')
  revalidatePath('/platform/subscriptions')
  revalidatePath('/platform/subscription-requests')
  revalidatePath('/platform/stores')
}

export async function extendPlatformSubscriptionAction(input: {
  storeId: string
  subscriptionEndsAt: string
  reason: string
}) {
  const { supabase } = await requirePlatformOwner()

  validateStoreId(input.storeId)

  const reason = validateReason(input.reason)
  const endDate = new Date(input.subscriptionEndsAt)

  if (
    !input.subscriptionEndsAt ||
    Number.isNaN(endDate.getTime()) ||
    endDate.getTime() <= Date.now()
  ) {
    throw new Error('اختر تاريخ انتهاء صحيحًا في المستقبل.')
  }

  const { data, error } = await supabase.rpc(
    'dokkan_platform_extend_subscription',
    {
      p_store_id: input.storeId,
      p_subscription_ends_at: endDate.toISOString(),
      p_reason: reason,
    },
  )

  if (error) {
    console.error('[platform-subscription-extend]', {
      code: error.code,
    })

    throw new Error(
      getSafeError(
        error,
        'تعذر تمديد الاشتراك. راجع حالة الاشتراك وتاريخ الانتهاء.',
      ),
    )
  }

  refreshSubscriptionPages()

  return {
    ok: true as const,
    data,
    message: 'تم تمديد الاشتراك وتسجيل العملية في سجل التدقيق.',
  }
}

export async function cancelPlatformPaidSubscriptionAction(input: {
  storeId: string
  reason: string
}) {
  const { supabase } = await requirePlatformOwner()

  validateStoreId(input.storeId)

  const reason = validateReason(input.reason)

  const { data, error } = await supabase.rpc(
    'dokkan_platform_cancel_paid_subscription',
    {
      p_store_id: input.storeId,
      p_reason: reason,
    },
  )

  if (error) {
    console.error('[platform-subscription-cancel]', {
      code: error.code,
    })

    throw new Error(
      getSafeError(
        error,
        'تعذر إلغاء الاشتراك المدفوع والتحويل إلى Free.',
      ),
    )
  }

  refreshSubscriptionPages()

  return {
    ok: true as const,
    data,
    message:
      'تم تحويل المتجر إلى الخطة المجانية مع الاحتفاظ بجميع بياناته.',
  }
}
