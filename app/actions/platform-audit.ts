'use server'

import { requirePlatformOwner } from '@/lib/tenant-context'

export type PlatformAuditEvent = {
  id: string
  actor_id: string | null
  actor_email: string | null
  action: string
  entity_type: string | null
  entity_id: string | null
  store_name: string | null
  old_values: unknown
  new_values: unknown
  reason: string | null
  created_at: string
  total_count: number
}

export type PlatformAuditFilters = {
  search?: string
  action?: string
  limit?: number
  offset?: number
}

export type PlatformAuditResult = {
  events: PlatformAuditEvent[]
  totalCount: number
}

export async function getPlatformAuditEventsAction(
  filters: PlatformAuditFilters = {},
): Promise<PlatformAuditResult> {
  const { supabase } = await requirePlatformOwner()

  const search =
    typeof filters.search === 'string'
      ? filters.search.trim().slice(0, 150)
      : ''

  const action =
    typeof filters.action === 'string'
      ? filters.action.trim().slice(0, 100)
      : ''

  const requestedLimit = Number(filters.limit ?? 50)
  const requestedOffset = Number(filters.offset ?? 0)

  const limit = Number.isFinite(requestedLimit)
    ? Math.min(Math.max(Math.trunc(requestedLimit), 1), 100)
    : 50

  const offset = Number.isFinite(requestedOffset)
    ? Math.max(Math.trunc(requestedOffset), 0)
    : 0

  const { data, error } = await supabase.rpc(
    'dokkan_platform_audit_events_admin',
    {
      p_search: search || null,
      p_action: action || null,
      p_limit: limit,
      p_offset: offset,
    },
  )

  if (error) {
    console.error('[platform-audit-events]', {
      code: error.code,
    })

    if (error.message?.includes('not authorized')) {
      throw new Error('ليس لديك صلاحية عرض سجل عمليات المنصة.')
    }

    throw new Error('تعذر تحميل سجل عمليات المنصة.')
  }

  const events = (Array.isArray(data) ? data : []) as PlatformAuditEvent[]

  return {
    events,
    totalCount: Number(events[0]?.total_count ?? 0),
  }
}