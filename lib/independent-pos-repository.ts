import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'

const PAGE_SIZE = 500

async function fetchAllMovements(
  storeId: string,
  branchIds: string[]
) {
  if (branchIds.length === 0) return []

  const admin = createAdminClient()
  const rows: Array<{
    branch_id: string
    product_variant_id: string
    movement_type: string
    quantity: number | string
  }> = []

  let offset = 0

  while (true) {
    const { data, error } = await admin
      .from('dokkan_inventory_movements')
      .select('branch_id, product_variant_id, movement_type, quantity')
      .eq('store_id', storeId)
      .in('branch_id', branchIds)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1)

    if (error) {
      throw new Error('POS_MOVEMENTS_LOAD_FAILED')
    }

    const page = data ?? []
    rows.push(...page)

    if (page.length < PAGE_SIZE) break

    offset += PAGE_SIZE
  }

  return rows
}

export async function getIndependentPosData(
  storeId: string,
  branches: Array<{ id: string; name: string; status: string }>
) {
  const admin = createAdminClient()
  const branchIds = branches.map((branch) => branch.id)

  const [
    productsResult,
    customersResult,
    settingsResult,
    movements,
  ] = await Promise.all([
    admin
      .from('dokkan_products')
      .select(`
        id,
        store_id,
        name,
        category,
        brand,
        status,
        created_at,
        dokkan_product_variants(
          id,
          sku,
          barcode,
          size,
          color,
          price
        )
      `)
      .eq('store_id', storeId)
      .eq('status', 'active')
      .order('created_at', { ascending: true }),

    admin.rpc('dokkan_list_customers', {
      p_store_id: storeId,
      p_search: null,
    }),

    admin.rpc('dokkan_get_store_settings', {
      p_store_id: storeId,
    }),

    fetchAllMovements(storeId, branchIds),
  ])

  if (productsResult.error) {
    throw new Error('POS_PRODUCTS_LOAD_FAILED')
  }

  if (customersResult.error) {
    throw new Error('POS_CUSTOMERS_LOAD_FAILED')
  }

  if (settingsResult.error) {
    throw new Error('POS_SETTINGS_LOAD_FAILED')
  }

  return {
    products: productsResult.data ?? [],
    branches,
    movements,
    customers: customersResult.data ?? [],
    settings: settingsResult.data,
  }
}