import 'server-only'

import { createClient } from '@/lib/supabase/server'
import { requireStorePinSession } from '@/lib/store-section-pin'
import {
  requireRedaBranch,
  requireRedaContext,
  requireRedaPurchase,
} from '@/lib/reda-scope'

const INVENTORY_PAGE_SIZE = 500

async function fetchAllPages<T>(
  fetchPage: (
    from: number,
    to: number
  ) => PromiseLike<{
    data: T[] | null
    error: unknown
  }>
): Promise<T[]> {
  const rows: T[] = []
  let offset = 0

  while (true) {
    const { data, error } = await fetchPage(
      offset,
      offset + INVENTORY_PAGE_SIZE - 1
    )

    if (error) {
      throw new Error('Unable to load all inventory movements')
    }

    const page = data ?? []
    rows.push(...page)

    if (page.length < INVENTORY_PAGE_SIZE) {
      break
    }

    offset += INVENTORY_PAGE_SIZE
  }

  return rows
}

async function getScopedStore(storeId?: string) {
  const context = await requireRedaContext()

  if (storeId && storeId !== context.storeId) {
    throw new Error('STORE_ACCESS_DENIED')
  }

  return {
    context,
    supabase: context.supabase,
    storeId: context.storeId,
  }
}

async function filterAccessibleBranches<
  T extends { id: string }
>(
  branches: T[],
  context: Awaited<ReturnType<typeof requireRedaContext>>
): Promise<T[]> {
  const role = context.membership.role

  if (role === 'owner' || role === 'admin') {
    return branches
  }

  const { data: assignments, error } = await context.supabase
    .from('dokkan_member_branches')
    .select('branch_id')
    .eq('store_id', context.storeId)
    .eq('member_id', context.membership.id)

  if (error) {
    throw new Error('Unable to load branch assignments')
  }

  const allowedIds = new Set(
    (assignments ?? []).map((item) => item.branch_id)
  )

  return branches.filter((branch) => allowedIds.has(branch.id))
}

function calculateBranchStock(
  movements: Array<{
    branch_id: string
    product_variant_id: string
    movement_type: string
    quantity: number | string
  }>
) {
  const balances = new Map<string, number>()

  for (const movement of movements) {
    const quantity = Number(movement.quantity)

    if (!Number.isFinite(quantity)) continue

    let signedQuantity = 0

    switch (movement.movement_type) {
      case 'opening':
      case 'purchase':
      case 'return':
      case 'transfer_in':
      case 'adjustment':
        signedQuantity = quantity
        break

      case 'sale':
      case 'transfer_out':
      case 'damage':
        signedQuantity = -quantity
        break

      default:
        continue
    }

    const key = `${movement.branch_id}:${movement.product_variant_id}`

    balances.set(
      key,
      (balances.get(key) ?? 0) + signedQuantity
    )
  }

  return Array.from(balances.entries()).map(([key, quantity]) => {
    const separatorIndex = key.indexOf(':')

    return {
      branch_id: key.slice(0, separatorIndex),
      product_variant_id: key.slice(separatorIndex + 1),
      quantity,
    }
  })
}

export async function getCurrentUser() {
  const supabase = await createClient()
  const { data, error } = await supabase.auth.getUser()

  if (error) throw new Error('Unable to resolve authenticated user')

  return data.user
}

export async function listDokkanStores() {
  const { supabase, storeId } = await getScopedStore()

  const { data, error } = await supabase
    .from('dokkan_stores')
    .select(`
      id,
      name,
      phone,
      status,
      plan_code,
      subscription_status,
      created_at,
      dokkan_branches(id, name, address, status, created_at)
    `)
    .eq('id', storeId)
    .order('created_at', { ascending: true })

  if (error) throw new Error('Unable to load stores')

  return data ?? []
}

export async function listDokkanBranches(storeId: string) {
  const { supabase, storeId: scopedStoreId } =
    await getScopedStore(storeId)

  const { data, error } = await supabase
    .from('dokkan_branches')
    .select('id, store_id, name, address, status, created_at')
    .eq('store_id', scopedStoreId)
    .order('created_at', { ascending: true })

  if (error) throw new Error('Unable to load branches')

  return data ?? []
}

export async function listDokkanProducts(storeId: string) {
  const { context, supabase, storeId: scopedStoreId } =
    await getScopedStore(storeId)

  const variantsSelect =
    context.membership.role === 'owner'
      ? 'id, sku, barcode, size, color, price, cost, wholesale_price'
      : 'id, sku, barcode, size, color, price, wholesale_price'

  const { data, error } = await supabase
    .from('dokkan_products')
    .select(`
      id,
      store_id,
      supplier_id,
      name,
      category,
      brand,
      status,
      created_at,
      dokkan_product_variants(${variantsSelect})
    `)
    .eq('store_id', scopedStoreId)
    .order('created_at', { ascending: true })

  if (error) throw new Error('Unable to load products')

  return data ?? []
}

export async function listDokkanProductInventory(storeId: string) {
  const { context, supabase, storeId: scopedStoreId } =
    await getScopedStore(storeId)

  const variantsSelect =
    context.membership.role === 'owner'
      ? 'id, sku, barcode, size, color, price, cost, wholesale_price'
      : 'id, sku, barcode, size, color, price, wholesale_price'

  const [
    { data: products, error: productsError },
    { data: allBranches, error: branchesError },
    allMovements,
    { data: suppliers, error: suppliersError },
  ] = await Promise.all([
    supabase
      .from('dokkan_products')
      .select(`
        id,
        store_id,
        supplier_id,
        name,
        category,
        brand,
        status,
        created_at,
        dokkan_product_variants(${variantsSelect})
      `)
      .eq('store_id', scopedStoreId)
      .order('created_at', { ascending: true }),

    supabase
      .from('dokkan_branches')
      .select('id, store_id, name, address, status')
      .eq('store_id', scopedStoreId)
      .order('created_at', { ascending: true }),

    fetchAllPages<{
      id: string
      store_id: string
      branch_id: string
      product_variant_id: string
      movement_type: string
      quantity: number | string
      created_at: string
    }>((from, to) =>
      supabase
        .from('dokkan_inventory_movements')
        .select('id, store_id, branch_id, product_variant_id, movement_type, quantity, created_at')
        .eq('store_id', scopedStoreId)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    ),

    supabase
      .from('dokkan_suppliers')
      .select('id, store_id, name, phone, status')
      .eq('store_id', scopedStoreId)
      .order('name', { ascending: true }),
  ])

  if (
    productsError ||
    branchesError ||
    suppliersError
  ) {
    throw new Error('Unable to load product inventory')
  }

  const branches = await filterAccessibleBranches(
    allBranches ?? [],
    context
  )

  const allowedBranchIds = new Set(
    branches.map((branch) => branch.id)
  )

  const movements = allMovements.filter(
    (movement) => allowedBranchIds.has(movement.branch_id)
  )

  const branchStock = calculateBranchStock(movements)

  const supplierById = new Map(
    (suppliers ?? []).map((supplier) => [
      supplier.id,
      supplier,
    ])
  )

  const productsWithSuppliers = (products ?? []).map((product) => ({
    ...product,
    supplier: product.supplier_id
      ? supplierById.get(product.supplier_id) ?? null
      : null,
  }))

  return {
    products: productsWithSuppliers,
    branches,
    movements,
    suppliers: suppliers ?? [],
    branchStock,
  }
}

export async function listDokkanPosCatalog(storeId: string) {
  const { context, supabase, storeId: scopedStoreId } =
    await getScopedStore(storeId)

  const [
    { data: allBranches, error: branchesError },
    { data: products, error: productsError },
  ] = await Promise.all([
    supabase
      .from('dokkan_branches')
      .select('id, store_id, name, status')
      .eq('store_id', scopedStoreId)
      .eq('status', 'active')
      .order('created_at', { ascending: true }),

    supabase
      .from('dokkan_products')
      .select(`
        id,
        store_id,
        name,
        category,
        brand,
        status,
        created_at,
        dokkan_product_variants(id, sku, barcode, size, color, price)
      `)
      .eq('store_id', scopedStoreId)
      .eq('status', 'active')
      .order('created_at', { ascending: true }),
  ])

  if (branchesError || productsError) {
    throw new Error('Unable to load POS catalog')
  }

  const branches = await filterAccessibleBranches(
    allBranches ?? [],
    context
  )

  const branchIds = branches.map((branch) => branch.id)

  let movements: Array<{
    branch_id: string
    product_variant_id: string
    movement_type: string
    quantity: number
  }> = []

  if (branchIds.length > 0) {
    movements = await fetchAllPages<{
      branch_id: string
      product_variant_id: string
      movement_type: string
      quantity: number
    }>((from, to) =>
      supabase
        .from('dokkan_inventory_movements')
        .select('branch_id, product_variant_id, movement_type, quantity')
        .eq('store_id', scopedStoreId)
        .in('branch_id', branchIds)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    )
  }

  return {
    products: products ?? [],
    branches,
    movements,
  }
}

export async function createDokkanStore(_name: string, _phone?: string) {
  throw new Error('REDA_STORE_CREATION_DISABLED')
}

export async function createDokkanBranch(
  storeId: string,
  name: string,
  address?: string
) {
  const { supabase, storeId: scopedStoreId } =
    await getScopedStore(storeId)

  await requireRedaContext(['owner', 'admin'])

  const { data, error } = await supabase.rpc('dokkan_create_branch', {
    target_store_id: scopedStoreId,
    branch_name: name,
    branch_address: address ?? null,
  })

  if (error) throw new Error('Unable to create branch')

  return data as string
}

export async function recordDokkanExpense(input: {
  storeId: string
  branchId: string
  title: string
  category: string
  amount: number
  notes?: string
}) {
  const { supabase, storeId } = await getScopedStore(input.storeId)

  await requireRedaContext(['owner', 'admin'])
  await requireRedaBranch(input.branchId)

  const { data, error } = await supabase.rpc('dokkan_record_expense', {
    target_store_id: storeId,
    target_branch_id: input.branchId,
    expense_title: input.title,
    expense_category: input.category,
    expense_amount: input.amount,
    expense_notes: input.notes ?? null,
  })

  if (error) throw new Error('Unable to record expense')

  return data as string
}

export async function getCurrentMemberContext() {
  const { context } = await getScopedStore()

  return {
    user: context.user,
    member: context.membership,
    storeName: context.storeName,
    storeIds: [context.storeId],
  }
}

export async function listDokkanCustomers(
  storeId: string,
  search?: string
) {
  const { supabase, storeId: scopedStoreId } =
    await getScopedStore(storeId)

  const { data, error } = await supabase.rpc('dokkan_list_customers', {
    p_store_id: scopedStoreId,
    p_search: search ?? null,
  })

  if (error) throw new Error('Unable to load customers')

  return data ?? []
}

export async function listDokkanSuppliers(
  storeId: string,
  search?: string
) {
  const { context, supabase, storeId: scopedStoreId } =
    await getScopedStore(storeId)

  const pinTokenHash = await requireStorePinSession(
    context,
    'owner'
  )

  if (!/^[0-9a-f]{64}$/i.test(pinTokenHash)) {
    throw new Error('STORE_PIN_REQUIRED')
  }

  const { data, error } = await supabase.rpc(
    'dokkan_list_suppliers',
    {
      p_store_id: scopedStoreId,
      p_search: search ?? null,
      p_pin_token_hash: pinTokenHash,
    }
  )

  if (error) throw new Error('Unable to load suppliers')

  return data ?? []
}

export async function getDokkanStoreSettings(storeId: string) {
  const { supabase, storeId: scopedStoreId } =
    await getScopedStore(storeId)

  const { data, error } = await supabase.rpc(
    'dokkan_get_store_settings',
    { p_store_id: scopedStoreId }
  )

  if (error) throw new Error('Unable to load store settings')

  return data
}

export async function listDokkanPurchases(
  storeId: string,
  search?: string
) {
  const { context, supabase, storeId: scopedStoreId } =
    await getScopedStore(storeId)

  const pinTokenHash = await requireStorePinSession(context, 'owner')

  if (!/^[0-9a-f]{64}$/i.test(pinTokenHash)) {
    throw new Error('STORE_PIN_REQUIRED')
  }

  const { data, error } = await supabase.rpc('dokkan_list_purchases', {
    p_store_id: scopedStoreId,
    p_search: search ?? null,
    p_pin_token_hash: pinTokenHash,
  })

  if (error) throw new Error('Unable to load purchases')

  return data ?? []
}

export async function listDokkanSales(storeId: string) {
  const { supabase, storeId: scopedStoreId } =
    await getScopedStore(storeId)

  const { data, error } = await supabase
    .from('dokkan_sales')
    .select(`
      id,
      branch_id,
      subtotal,
      discount,
      total,
      amount_paid,
      remaining,
      payment_method,
      status,
      notes,
      created_at,
      dokkan_branches(name),
      dokkan_customers(name, phone),
      dokkan_sale_items(
        id,
        quantity,
        unit_price,
        discount,
        dokkan_product_variants(
          sku,
          size,
          color,
          dokkan_products(name)
        )
      )
    `)
    .eq('store_id', scopedStoreId)
    .order('created_at', { ascending: false })
    .limit(500)

  if (error) {
    console.error('[Sales] Failed to load sales:', error)
    throw new Error('تعذر تحميل فواتير المبيعات')
  }

  return data ?? []
}

export async function getDokkanPurchase(purchaseId: string) {
  const { context, supabase } = await getScopedStore()

  await requireRedaPurchase(purchaseId)

  const pinTokenHash = await requireStorePinSession(context, 'owner')

  if (!/^[0-9a-f]{64}$/i.test(pinTokenHash)) {
    throw new Error('STORE_PIN_REQUIRED')
  }

  const { data, error } = await supabase.rpc(
    'dokkan_get_purchase',
    {
      p_purchase_id: purchaseId,
      p_pin_token_hash: pinTokenHash,
    }
  )

  if (error) throw new Error('Unable to load purchase')

  return data
}

export async function listDokkanPurchaseCatalog(storeId: string) {
  const { context, supabase, storeId: scopedStoreId } =
    await getScopedStore(storeId)

  const pinTokenHash = await requireStorePinSession(
    context,
    'inventory'
  )

  if (!/^[0-9a-f]{64}$/i.test(pinTokenHash)) {
    throw new Error('STORE_PIN_REQUIRED')
  }

  const [
    { data: products, error: productsError },
    { data: allBranches, error: branchesError },
    { data: suppliers, error: suppliersError },
    { data: variantSuppliers, error: variantSuppliersError },
  ] = await Promise.all([
    supabase
      .from('dokkan_products')
      .select(`
        id,
        name,
        store_id,
        dokkan_product_variants(id, sku, size, color, cost)
      `)
      .eq('store_id', scopedStoreId)
      .eq('status', 'active')
      .order('name'),

    supabase
      .from('dokkan_branches')
      .select('id, name, status, store_id')
      .eq('store_id', scopedStoreId)
      .eq('status', 'active')
      .order('name'),

    supabase
      .from('dokkan_suppliers')
      .select('id, name, phone')
      .eq('store_id', scopedStoreId)
      .eq('status', 'active')
      .order('name'),

    supabase.rpc('dokkan_list_store_variant_suppliers', {
      p_store_id: scopedStoreId,
      p_pin_token_hash: pinTokenHash,
    }),
  ])

  if (
    productsError ||
    branchesError ||
    suppliersError ||
    variantSuppliersError
  ) {
    throw new Error('Unable to load purchase catalog')
  }

  const branches = await filterAccessibleBranches(
    allBranches ?? [],
    context
  )

  return {
    products: products ?? [],
    branches,
    suppliers: suppliers ?? [],
    variantSuppliers: (variantSuppliers ?? []).map((link: {
      product_variant_id: string
      supplier_id: string
      unit_cost: number | string
      is_default: boolean
    }) => ({
      product_variant_id: link.product_variant_id,
      supplier_id: link.supplier_id,
      unit_cost: Number(link.unit_cost),
      is_default: Boolean(link.is_default),
    })),
  }
}

export async function listDokkanAuditEvents(storeId: string) {
  const { supabase, storeId: scopedStoreId } =
    await getScopedStore(storeId)

  return fetchAllPages<{
    id: string
    actor_id: string | null
    action: string
    entity_type: string
    entity_id: string
    metadata: Record<string, unknown> | null
    created_at: string
    branch_id: string | null
  }>((from, to) =>
    supabase
      .from('dokkan_audit_events')
      .select(`
        id,
        actor_id,
        action,
        entity_type,
        entity_id,
        metadata,
        created_at,
        branch_id
      `)
      .eq('store_id', scopedStoreId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to)
  )
}

export async function getDashboardData() {
  const { context, supabase, storeId } = await getScopedStore()

  const [
    { data: sales, error: salesError },
    { data: expenses, error: expensesError },
    { data: movements, error: movementsError },
  ] = await Promise.all([
    supabase
      .from('dokkan_sales')
      .select(`
        id,
        total,
        created_at,
        dokkan_sale_items(
          quantity,
          unit_price,
          discount,
          dokkan_product_variants(
            dokkan_products(name)
          )
        )
      `)
      .eq('store_id', storeId),

    supabase
      .from('dokkan_expenses')
      .select('amount')
      .eq('store_id', storeId),

    supabase
      .from('dokkan_inventory_movements')
      .select('movement_type, quantity, product_variant_id, branch_id, created_at')
      .eq('store_id', storeId),
  ])

  if (salesError || expensesError || movementsError) {
    throw new Error('Unable to load dashboard data')
  }

  const saleRows = sales ?? []
  const movementRows = movements ?? []

  const inventory = new Map<string, number>()

  for (const movement of movementRows) {
    const sign = [
      'opening',
      'purchase',
      'return',
      'adjustment',
      'transfer_in',
    ].includes(movement.movement_type)
      ? 1
      : -1

    const key = `${movement.branch_id}:${movement.product_variant_id}`

    inventory.set(
      key,
      (inventory.get(key) ?? 0) + sign * movement.quantity
    )
  }

  const productUnits = new Map<
    string,
    { name: string; quantity: number; total: number }
  >()

  for (const sale of saleRows) {
    for (const item of sale.dokkan_sale_items ?? []) {
      const variant = Array.isArray(item.dokkan_product_variants)
        ? item.dokkan_product_variants[0]
        : item.dokkan_product_variants

      const product = Array.isArray(variant?.dokkan_products)
        ? variant.dokkan_products[0]
        : variant?.dokkan_products

      const name = product?.name ?? 'منتج'

      const current = productUnits.get(name) ?? {
        name,
        quantity: 0,
        total: 0,
      }

      current.quantity += item.quantity
      current.total +=
        item.quantity * Number(item.unit_price) -
        Number(item.discount)

      productUnits.set(name, current)
    }
  }

  const salesByDay = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(
      Date.now() - (6 - index) * 24 * 60 * 60 * 1000
    )

    const key = date.toISOString().slice(0, 10)

    return {
      label: date.toLocaleDateString('ar-EG', {
        weekday: 'short',
        timeZone: 'Africa/Cairo',
      }),
      total: saleRows
        .filter((sale) => sale.created_at.slice(0, 10) === key)
        .reduce((sum, sale) => sum + Number(sale.total), 0),
    }
  })

  return {
    displayName:
      context.membership?.display_name ||
      context.user.user_metadata?.display_name ||
      context.user.email ||
      null,

    role: context.membership?.role ?? null,
    storeName: context.storeName,

    salesTotal: saleRows.reduce(
      (sum, sale) => sum + Number(sale.total),
      0
    ),

    salesCount: saleRows.length,

    expensesTotal: (expenses ?? []).reduce(
      (sum, expense) => sum + Number(expense.amount),
      0
    ),

    inventoryUnits: Array.from(inventory.values()).reduce(
      (sum, quantity) => sum + Math.max(quantity, 0),
      0
    ),

    lowStockCount: Array.from(inventory.values()).filter(
      (quantity) => quantity > 0 && quantity < 5
    ).length,

    salesByDay,

    topProducts: Array.from(productUnits.values())
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 5),
  }
}