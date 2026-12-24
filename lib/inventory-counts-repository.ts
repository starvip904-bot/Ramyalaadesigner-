
import 'server-only'

import { requireRedaContext } from '@/lib/reda-scope'

const COUNT_ROLES = [
  'owner',
  'manager',
  'admin',
  'stock_manager',
]

const PAGE_SIZE = 500

async function fetchAllPages<T>(
  fetchPage: (
    from: number,
    to: number
  ) => PromiseLike<{
    data: T[] | null
    error: unknown
  }>,
  errorMessage: string
): Promise<T[]> {
  const rows: T[] = []
  let offset = 0

  while (true) {
    const { data, error } = await fetchPage(
      offset,
      offset + PAGE_SIZE - 1
    )

    if (error) {
      console.error('[Inventory Counts] Pagination failed:', error)
      throw new Error(errorMessage)
    }

    const page = data ?? []
    rows.push(...page)

    if (page.length < PAGE_SIZE) {
      break
    }

    offset += PAGE_SIZE
  }

  return rows
}

export type InventoryCountStatus =
  | 'draft'
  | 'counting'
  | 'review'
  | 'approved'
  | 'cancelled'

export type InventoryCountSummary = {
  count_id: string
  store_id: string
  branch_id: string
  branch_name: string
  count_number: string
  count_type: 'full' | 'partial'
  status: InventoryCountStatus
  notes: string | null
  created_by: string | null
  started_by: string | null
  approved_by: string | null
  started_at: string | null
  approved_at: string | null
  original_count_id: string | null
  created_at: string
  updated_at: string
  total_items: number
  counted_items: number
  total_difference: number
}

export type InventoryCountItem = {
  id: string
  count_id: string
  store_id: string
  branch_id: string
  product_variant_id: string
  product_name: string
  category: string | null
  brand: string | null
  sku: string | null
  barcode: string | null
  size: string | null
  color: string | null
  system_quantity_at_start: number
  system_quantity_at_count: number | null
  actual_quantity: number | null
  difference: number | null
  counted_by: string | null
  count_at: string | null
  created_at: string
  updated_at: string
}

export type InventoryCountEvent = {
  id: string
  count_id: string
  actor_id: string | null
  event_type: string
  metadata: Record<string, unknown>
  created_at: string
}

export type InventoryCountAdjustment = {
  id: string
  count_id: string
  count_item_id: string
  product_variant_id: string
  movement_id: string
  adjustment_quantity: number
  created_at: string
}

export type InventoryCountDetails = {
  count: {
    id: string
    store_id: string
    branch_id: string
    count_number: string
    count_type: 'full' | 'partial'
    status: InventoryCountStatus
    notes: string | null
    created_by: string | null
    started_by: string | null
    approved_by: string | null
    started_at: string | null
    approved_at: string | null
    original_count_id: string | null
    created_at: string
    updated_at: string
  }
  branch_name: string
  items: InventoryCountItem[]
  events: InventoryCountEvent[]
  adjustments: InventoryCountAdjustment[]
}

export type InventoryCountBranch = {
  id: string
  store_id: string
  name: string
  address: string | null
  status: 'active' | 'inactive'
}

export type InventoryCountProduct = {
  id: string
  store_id: string
  name: string
  category: string | null
  brand: string | null
  status: 'active' | 'inactive'
  dokkan_product_variants: {
    id: string
    sku: string
    barcode: string | null
    size: string | null
    color: string | null
    price: number
    cost: number
  }[]
}

async function getManagerAllowedBranchIds(
  context: Awaited<ReturnType<typeof requireRedaContext>>
): Promise<string[] | null> {
  if (context.membership.role !== 'manager') {
    return null
  }

  const { data, error } = await context.supabase
    .from('dokkan_member_branches')
    .select('branch_id')
    .eq('store_id', context.storeId)
    .eq('member_id', context.membership.id)

  if (error) {
    console.error(
      '[Inventory Counts] Branch assignments failed:',
      error.code
    )
    throw new Error('تعذر التحقق من الفروع المسندة للمدير.')
  }

  return (data ?? []).map((item) => item.branch_id)
}

function ensureManagerBranchAccess(
  branchId: string,
  allowedBranchIds: string[] | null
) {
  if (
    allowedBranchIds !== null &&
    !allowedBranchIds.includes(branchId)
  ) {
    throw new Error('ليس لديك صلاحية الوصول إلى هذا الفرع.')
  }
}

export async function getInventoryCountsPageData(input?: {
  branchId?: string
  status?: InventoryCountStatus
}) {
  const context = await requireRedaContext(COUNT_ROLES)

  const branchId = input?.branchId || null
  const status = input?.status || null

  const allowedBranchIds =
    await getManagerAllowedBranchIds(context)

  if (branchId) {
    ensureManagerBranchAccess(branchId, allowedBranchIds)
  }

  const [
    allCounts,
    allBranches,
    allProducts,
  ] = await Promise.all([
    fetchAllPages<InventoryCountSummary>(
      (from, to) =>
        context.supabase
          .rpc('dokkan_list_inventory_counts', {
            p_store_id: context.storeId,
            p_branch_id: branchId,
            p_status: status,
          })
          .order('created_at', { ascending: false })
          .order('count_id', { ascending: true })
          .range(from, to),
      'تعذر تحميل قائمة الجرد.'
    ),

    fetchAllPages<InventoryCountBranch>(
      (from, to) =>
        context.supabase
          .from('dokkan_branches')
          .select('id, store_id, name, address, status')
          .eq('store_id', context.storeId)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to),
      'تعذر تحميل الفروع.'
    ),

    fetchAllPages<InventoryCountProduct>(
      (from, to) =>
        context.supabase
          .from('dokkan_products')
          .select(`
            id,
            store_id,
            name,
            category,
            brand,
            status,
            dokkan_product_variants(
              id,
              sku,
              barcode,
              size,
              color,
              price,
              cost
            )
          `)
          .eq('store_id', context.storeId)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to),
      'تعذر تحميل المنتجات.'
    ),
  ])

  const visibleCounts =
    allowedBranchIds === null
      ? allCounts
      : allCounts.filter((count) =>
          allowedBranchIds.includes(count.branch_id)
        )

  const visibleBranches =
    allowedBranchIds === null
      ? allBranches
      : allBranches.filter((branch) =>
          allowedBranchIds.includes(branch.id)
        )

  return {
    storeId: context.storeId,
    userRole: context.membership.role || null,
    canApprove: ['owner', 'manager'].includes(
      context.membership.role || ''
    ),
    counts: visibleCounts,
    branches: visibleBranches,
    products: allProducts,
  }
}

export async function getInventoryCountDetails(
  countId: string
): Promise<InventoryCountDetails> {
  if (!countId?.trim()) {
    throw new Error('يجب تحديد الجرد.')
  }

  const context = await requireRedaContext(COUNT_ROLES)

  const { data, error } = await context.supabase.rpc(
    'dokkan_get_inventory_count',
    {
      p_count_id: countId,
    }
  )

  if (error || !data) {
    console.error(
      '[Inventory Counts] Details failed:',
      error?.code
    )
    throw new Error('تعذر تحميل تفاصيل الجرد.')
  }

  const details = data as InventoryCountDetails

  if (
    !details.count ||
    details.count.store_id !== context.storeId ||
    !details.count.branch_id
  ) {
    throw new Error('بيانات الجرد غير صحيحة أو غير متاحة.')
  }

  const allowedBranchIds =
    await getManagerAllowedBranchIds(context)

  ensureManagerBranchAccess(
    details.count.branch_id,
    allowedBranchIds
  )

  return details
}
