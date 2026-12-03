
'use server'

import { revalidatePath } from 'next/cache'
import {
  requireRedaBranch,
  requireRedaContext,
} from '@/lib/reda-scope'
import { requireStoreSectionPin } from '@/lib/store-section-pin'

type SaveInventoryAlertThresholdInput = {
  storeId: string
  branchId: string
  variantId: string
  minimumQuantity: number
}

export async function saveInventoryAlertThresholdAction(
  input: SaveInventoryAlertThresholdInput
) {
  const context = await requireRedaContext(['owner', 'admin'])

  if (!input || !input.storeId || input.storeId !== context.storeId) {
    throw new Error('STORE_ACCESS_DENIED')
  }

  if (
    !input.branchId?.trim() ||
    !input.variantId?.trim() ||
    !Number.isSafeInteger(input.minimumQuantity) ||
    input.minimumQuantity < 0
  ) {
    throw new Error('راجع بيانات حد تنبيه المخزون.')
  }

  // التحقق من جلسة PIN واسترجاع رمز التحقق.
  const pinTokenHash = await requireStoreSectionPin(context)

  // التأكد أن الفرع تابع للمتجر الحالي ومسموح الوصول إليه.
  await requireRedaBranch(input.branchId)

  const { data, error } = await context.supabase.rpc(
    'dokkan_save_inventory_alert_threshold',
    {
      p_store_id: context.storeId,
      p_branch_id: input.branchId,
      p_product_variant_id: input.variantId,
      p_minimum_quantity: input.minimumQuantity,
      p_pin_token_hash: pinTokenHash,
    }
  )

  if (error) {
    console.error('[InventoryThreshold] Save failed:', {
      code: error.code,
      message: error.message,
    })

    const message = error.message?.toLowerCase() ?? ''

    if (
      message.includes('not authorized') ||
      message.includes('not authorized for branch')
    ) {
      throw new Error('ليس لديك صلاحية تعديل تنبيهات هذا الفرع.')
    }

    if (message.includes('invalid product variant')) {
      throw new Error('المنتج المحدد غير موجود في هذا المتجر.')
    }

    if (message.includes('store is not active')) {
      throw new Error('هذا المتجر غير نشط حاليًا.')
    }

    if (
      message.includes('pin') ||
      message.includes('session')
    ) {
      throw new Error('انتهت صلاحية الحماية. أدخل PIN مرة أخرى.')
    }

    throw new Error('تعذر حفظ حد تنبيه المخزون.')
  }

  if (!data) {
    throw new Error('لم يتم تأكيد حفظ حد تنبيه المخزون.')
  }

  revalidatePath('/inventory')
  revalidatePath('/products')
  revalidatePath('/dashboard')

  return {
    success: true,
    thresholdId: String(data),
  }
}
