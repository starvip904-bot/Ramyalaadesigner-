'use server'

import { getInventoryCountDetails } from '@/lib/inventory-counts-repository'
import { requireRedaContext } from '@/lib/reda-scope'
import { requireStorePinSession } from '@/lib/store-section-pin'

const COUNT_ROLES = [
  'owner',
  'manager',
  'admin',
  'stock_manager',
]

export async function getInventoryCountDetailsAction(
  countId: string
) {
  if (!countId?.trim()) {
    throw new Error('يجب تحديد الجرد.')
  }

  const context = await requireRedaContext(COUNT_ROLES)

  // استخدام جلسة PIN الخاصة بالمخزون، المطابقة لحماية صفحة الجرد.
  await requireStorePinSession(context, 'inventory')

  return getInventoryCountDetails(countId)
}