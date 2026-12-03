
'use server'

import { getInventoryCountDetails } from '@/lib/inventory-counts-repository'
import { requireRedaContext } from '@/lib/reda-scope'
import { requireStoreSectionPin } from '@/lib/store-section-pin'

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

  // لا يكفي أن تكون صفحة الجرد محمية؛ يجب حماية الإجراء نفسه أيضًا.
  await requireStoreSectionPin(context)

  return getInventoryCountDetails(countId)
}
