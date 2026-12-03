
'use server'

import { revalidatePath } from 'next/cache'
import {
  requireRedaBranch,
  requireRedaContext,
} from '@/lib/reda-scope'
import { requireStoreSectionPin } from '@/lib/store-section-pin'

export async function saveInventoryAlertThresholdAction(input: {
  storeId: string
  branchId: string
  variantId: string
  minimumQuantity: number
}) {
  const context = await requireRedaContext(['owner', 'admin'])

  // تأكيد أن العملية تخص المتجر الحالي.
  if (!input.storeId || input.storeId !== context.storeId) {
    throw new Error('STORE_ACCESS_DENIED')
  }

  // التحقق من البيانات قبل الحفظ.
  if (
    !input.branchId ||
    !input.variantId ||
    !Number.isInteger(input.minimumQuantity) ||
    input.minimumQuantity < 0
  ) {
    throw new Error('راجع بيانات حد تنبيه المخزون.')
  }

  // التحقق من جلسة PIN قبل تنفيذ أي تعديل.
  await requireStoreSectionPin(context)

  // التأكد أن الفرع تابع للمتجر الحالي ونشط.
  await requireRedaBranch(input.branchId)

  const { error } = await context.supabase
    .from('dokkan_inventory_alert_thresholds')
    .upsert(
      {
        store_id: context.storeId,
        branch_id: input.branchId,
        product_variant_id: input.variantId,
        minimum_quantity: input.minimumQuantity,
        updated_at: new Date().toISOString(),
      },
      {
        onConflict: 'branch_id,product_variant_id',
      }
    )

  if (error) {
    console.error('[InventoryThreshold] Save failed:', {
      code: error.code,
      message: error.message,
    })

    throw new Error('تعذر حفظ حد تنبيه المخزون.')
  }

  revalidatePath('/inventory')
  revalidatePath('/products')
  revalidatePath('/dashboard')
}
