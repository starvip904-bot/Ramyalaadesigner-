
'use server'

import {
  getSalesPageData,
  type SalesPageFilters,
} from '@/lib/sales-repository'

export async function getSalesPage(
  filters: SalesPageFilters = {}
) {
  try {
    const data = await getSalesPageData(filters)

    return {
      ok: true as const,
      data,
    }
  } catch (error) {
    console.error('[Sales Action] Failed to load sales page:', error)

    return {
      ok: false as const,
      message:
        error instanceof Error
          ? error.message
          : 'تعذر تحميل فواتير المبيعات',
    }
  }
}
