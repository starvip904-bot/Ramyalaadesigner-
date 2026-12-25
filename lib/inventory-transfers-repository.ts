
import 'server-only'

import { requireRedaContext } from '@/lib/reda-scope'

const PAGE_SIZE = 500
const EMPTY_BRANCH_ID = '00000000-0000-0000-0000-000000000000'

type PageResult<T> = {
  data: T[] | null
  error: { message: string } | null
}

async function fetchAllPages<T>(
  loadPage: (from: number, to: number) => PromiseLike<PageResult<T>>
): Promise<T[]> {
  const rows: T[] = []

  for (let from = 0; ; from += PAGE_SIZE) {
    const to = from + PAGE_SIZE - 1
    const { data, error } = await loadPage(from, to)

    if (error) {
      throw new Error(error.message)
    }

    const page = data ?? []
    rows.push(...page)

    if (page.length < PAGE_SIZE) {
      break
    }
  }

  return rows
}

export async function getInventoryTransfersPageData() {
  const context = await requireRedaContext([
    'owner',
    'admin',
    'manager',
    'stock_manager',
  ])

  const { supabase, storeId, membership } = context

  let allowedBranchIds: string[] | null = null

  // المالك ومدير النظام الإداري يصلان إلى جميع فروع المتجر.
  // المدير ومسؤول المخزون يقتصران على الفروع المسندة إليهما.
  if (
    membership.role !== 'owner' &&
    membership.role !== 'admin'
  ) {
    const { data: assignments, error: assignmentsError } =
      await supabase
        .from('dokkan_member_branches')
        .select('branch_id')
        .eq('store_id', storeId)
        .eq('member_id', membership.id)

    if (assignmentsError) {
      throw new Error('تعذر تحميل الفروع المسندة للمستخدم.')
    }

    allowedBranchIds = (assignments ?? []).map(
      (assignment) => assignment.branch_id
    )
  }

  const branchesQuery = supabase
    .from('dokkan_branches')
    .select('id, store_id, name, status')
    .eq('store_id', storeId)
    .eq('status', 'active')
    .order('name', { ascending: true })

  const productsQuery = supabase
    .from('dokkan_products')
    .select(`
      id,
      name,
      category,
      brand,
      status,
      dokkan_product_variants(
        id,
        product_id,
        sku,
        barcode,
        size,
        color,
        price,
        cost
      )
    `)
    .eq('store_id', storeId)
    .order('name', { ascending: true })

  const [
    { data: branches, error: branchesError },
    { data: products, error: productsError },
    transfers,
  ] = await Promise.all([
    branchesQuery,
    productsQuery,
    fetchAllPages((from, to) =>
      supabase
        .from('dokkan_inventory_transfers')
        .select(`
          id,
          store_id,
          source_branch_id,
          destination_branch_id,
          product_variant_id,
          quantity,
          status,
          requested_by,
          received_by,
          created_at,
          received_at,
          note,
          source_branch:dokkan_branches!dokkan_inventory_transfers_source_branch_id_fkey(
            id,
            name
          ),
          destination_branch:dokkan_branches!dokkan_inventory_transfers_destination_branch_id_fkey(
            id,
            name
          ),
          variant:dokkan_product_variants!dokkan_inventory_transfers_product_variant_id_fkey(
            id,
            sku,
            barcode,
            size,
            color,
            product:dokkan_products!dokkan_product_variants_product_id_fkey(
              id,
              name
            )
          )
        `)
        .eq('store_id', storeId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to)
    ),
  ])

  if (branchesError || productsError) {
    console.error('[Inventory Transfers] Page data loading failed:', {
      branchesError: branchesError?.message,
      productsError: productsError?.message,
    })

    throw new Error('تعذر تحميل بيانات تحويلات المخزون.')
  }

  const visibleBranches =
    allowedBranchIds === null
      ? branches ?? []
      : (branches ?? []).filter((branch) =>
          allowedBranchIds?.includes(branch.id)
        )

  const visibleTransfers =
    allowedBranchIds === null
      ? transfers
      : transfers.filter(
          (transfer) =>
            allowedBranchIds?.includes(transfer.source_branch_id) ||
            allowedBranchIds?.includes(transfer.destination_branch_id)
        )

  const normalizedTransfers = visibleTransfers.map((transfer) => {
    const sourceBranch = Array.isArray(transfer.source_branch)
      ? transfer.source_branch[0] ?? null
      : transfer.source_branch ?? null

    const destinationBranch = Array.isArray(
      transfer.destination_branch
    )
      ? transfer.destination_branch[0] ?? null
      : transfer.destination_branch ?? null

    const relatedVariant = Array.isArray(transfer.variant)
      ? transfer.variant[0] ?? null
      : transfer.variant ?? null

    const relatedProduct = relatedVariant
      ? Array.isArray(relatedVariant.product)
        ? relatedVariant.product[0] ?? null
        : relatedVariant.product ?? null
      : null

    const variant = relatedVariant
      ? {
          ...relatedVariant,
          product: relatedProduct,
        }
      : null

    return {
      ...transfer,
      source_branch: sourceBranch,
      destination_branch: destinationBranch,
      variant,
    }
  })

  let movementsQuery = supabase
    .from('dokkan_inventory_movements')
    .select(`
      id,
      store_id,
      branch_id,
      product_variant_id,
      movement_type,
      quantity,
      created_at
    `)
    .eq('store_id', storeId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })

  if (allowedBranchIds !== null) {
    movementsQuery =
      allowedBranchIds.length > 0
        ? movementsQuery.in('branch_id', allowedBranchIds)
        : movementsQuery.eq('branch_id', EMPTY_BRANCH_ID)
  }

  const movements = await fetchAllPages((from, to) =>
    movementsQuery.range(from, to)
  )

  return {
    role: membership.role,
    storeId,
    branches: visibleBranches,
    products: products ?? [],
    movements,
    transfers: normalizedTransfers,
  }
}
