
import 'server-only'

import { requireRedaContext } from '@/lib/reda-scope'
import { createAdminClient } from '@/lib/supabase/admin'

const PAGE_SIZE = 500

export const RETURNS_PAGE_ROLES = [
  'owner',
  'admin',
  'manager',
  'cashier',
]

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
      offset + PAGE_SIZE - 1
    )

    if (error) {
      console.error('[Returns] Paginated query failed:', error)
      throw new Error('تعذر تحميل بيانات المرتجعات بالكامل')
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

function normalizeOne<T>(
  value: T | T[] | null | undefined
): T | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

function splitIntoBatches<T>(
  items: T[],
  size: number
): T[][] {
  const batches: T[][] = []

  for (let index = 0; index < items.length; index += size) {
    batches.push(items.slice(index, index + size))
  }

  return batches
}

export async function getReturnsPageData() {
  // التحقق من الدور قبل استخدام اتصال الخادم الإداري.
  const context = await requireRedaContext(RETURNS_PAGE_ROLES)

  const { storeId } = context
  const role = context.membership.role

  const admin = createAdminClient()

  // المالك والمدير الإداري لهما صلاحية جميع فروع المتجر.
  // باقي الأدوار لا ترى إلا الفروع المسندة إليها صراحةً.
  let allowedBranchIds: string[] | null = null

  if (role !== 'owner' && role !== 'admin') {
    const { data: assignments, error: assignmentsError } =
      await context.supabase
        .from('dokkan_member_branches')
        .select('branch_id')
        .eq('store_id', storeId)
        .eq('member_id', context.membership.id)

    if (assignmentsError) {
      console.error(
        '[Returns] Branch assignments lookup failed:',
        assignmentsError
      )

      throw new Error('تعذر التحقق من الفروع المسموح بها')
    }

    allowedBranchIds = Array.from(
      new Set((assignments ?? []).map((item) => item.branch_id))
    )

    if (allowedBranchIds.length === 0) {
      return {
        sales: [],
        returns: [],
        exchangeProducts: [],
        exchangeSettlements: [],
      }
    }
  }

  let salesQuery = admin
    .from('dokkan_sales')
    .select(`
      id,
      store_id,
      branch_id,
      subtotal,
      discount,
      tax_enabled,
      tax_rate,
      tax_amount,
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
        product_variant_id,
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
    .eq('store_id', storeId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })

  let returnsQuery = admin
    .from('dokkan_sale_returns')
    .select(`
      id,
      sale_id,
      branch_id,
      return_type,
      refund_amount,
      applied_to_balance,
      refund_method,
      exchange_difference,
      exchange_payment_method,
      exchange_difference_direction,
      notes,
      created_at,
      dokkan_sale_return_items(
        product_variant_id,
        quantity,
        amount,
        item_condition,
        dokkan_product_variants(
          sku,
          size,
          color,
          dokkan_products(name)
        )
      ),
      dokkan_sale_return_exchange_items(
        id,
        product_variant_id,
        quantity,
        unit_price,
        amount,
        dokkan_product_variants(
          sku,
          size,
          color,
          dokkan_products(name)
        )
      )
    `)
    .eq('store_id', storeId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })

  let variantsQuery = admin
    .from('dokkan_product_variants')
    .select(`
      id,
      product_id,
      sku,
      barcode,
      size,
      color,
      price,
      dokkan_products!inner(name, status)
    `)
    .eq('store_id', storeId)
    .eq('dokkan_products.status', 'active')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })

  let movementsQuery = admin
    .from('dokkan_inventory_movements')
    .select(`
      id,
      created_at,
      branch_id,
      product_variant_id,
      movement_type,
      quantity
    `)
    .eq('store_id', storeId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })

  // تطبيق نطاق الفروع على كل البيانات الحساسة.
  if (allowedBranchIds) {
    salesQuery = salesQuery.in('branch_id', allowedBranchIds)
    returnsQuery = returnsQuery.in('branch_id', allowedBranchIds)
    movementsQuery = movementsQuery.in('branch_id', allowedBranchIds)
  }

  // جلب جميع الصفحات بدل الاعتماد على حد ثابت.
  const [
    salesRows,
    returnRows,
    variantRows,
    movementRows,
  ] = await Promise.all([
    fetchAllPages((from, to) =>
      salesQuery.range(from, to)
    ),

    fetchAllPages((from, to) =>
      returnsQuery.range(from, to)
    ),

    fetchAllPages((from, to) =>
      variantsQuery.range(from, to)
    ),

    fetchAllPages((from, to) =>
      movementsQuery.range(from, to)
    ),
  ])

  const sales = salesRows.map((sale) => {
    const branch = normalizeOne(sale.dokkan_branches)
    const customer = normalizeOne(sale.dokkan_customers)

    const items = (sale.dokkan_sale_items ?? []).map((item) => {
      const variant = normalizeOne(item.dokkan_product_variants)

      const product = variant
        ? normalizeOne(variant.dokkan_products)
        : null

      return {
        ...item,
        dokkan_product_variants: variant
          ? {
              ...variant,
              dokkan_products: product,
            }
          : null,
      }
    })

    return {
      ...sale,
      dokkan_branches: branch,
      dokkan_customers: customer,
      dokkan_sale_items: items,
    }
  })

  const salesById = new Map(
    sales.map((sale) => [sale.id, sale])
  )

  const returns = returnRows.map((record) => {
    const items = (
      record.dokkan_sale_return_items ?? []
    ).map((item) => {
      const variant = normalizeOne(item.dokkan_product_variants)

      const product = variant
        ? normalizeOne(variant.dokkan_products)
        : null

      return {
        ...item,
        dokkan_product_variants: variant
          ? {
              ...variant,
              dokkan_products: product,
            }
          : null,
      }
    })

    const exchangeItems = (
      record.dokkan_sale_return_exchange_items ?? []
    ).map((item) => {
      const variant = normalizeOne(item.dokkan_product_variants)

      const product = variant
        ? normalizeOne(variant.dokkan_products)
        : null

      return {
        ...item,
        dokkan_product_variants: variant
          ? {
              ...variant,
              dokkan_products: product,
            }
          : null,
      }
    })

    return {
      ...record,
      dokkan_sale_return_items: items,
      dokkan_sale_return_exchange_items: exchangeItems,
      original_sale: salesById.get(record.sale_id) ?? null,
    }
  })

  // تحميل التسويات على دفعات لتجنب إرسال قائمة IDs كبيرة مرة واحدة.
  const returnIds = returns.map((record) => record.id)

  const settlementBatches = splitIntoBatches(returnIds, PAGE_SIZE)

  const settlementResults = await Promise.all(
    settlementBatches.map((batch) =>
      fetchAllPages((from, to) =>
        admin
          .from('dokkan_sale_exchange_settlements')
          .select(`
            id,
            sale_id,
            branch_id,
            return_id,
            settlement_type,
            amount,
            payment_method,
            created_at
          `)
          .eq('store_id', storeId)
          .in('return_id', batch)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to)
      )
    )
  )

  const settlementRows = settlementResults.flat()

  // حساب رصيد كل صنف داخل الفروع المسموح بها.
  const stockByBranchAndVariant = new Map<string, number>()

  const positiveMovementTypes = [
    'opening',
    'purchase',
    'return',
    'adjustment',
    'transfer_in',
  ]

  const negativeMovementTypes = [
    'sale',
    'transfer_out',
    'damage',
  ]

  for (const movement of movementRows) {
    const key = `${movement.branch_id}:${movement.product_variant_id}`

    const sign = positiveMovementTypes.includes(movement.movement_type)
      ? 1
      : negativeMovementTypes.includes(movement.movement_type)
        ? -1
        : 0

    stockByBranchAndVariant.set(
      key,
      (stockByBranchAndVariant.get(key) ?? 0) +
        sign * Number(movement.quantity)
    )
  }

  const variants = variantRows.filter((variant) => {
    if (!allowedBranchIds) return true

    return Array.from(stockByBranchAndVariant.keys()).some((key) => {
      const variantId = key.slice(key.indexOf(':') + 1)
      return variantId === variant.id
    })
  })

  const exchangeProducts = variants.map((variant) => {
    const product = normalizeOne(variant.dokkan_products)

    const stockByBranch: Record<string, number> = {}

    for (const [key, quantity] of stockByBranchAndVariant.entries()) {
      const separatorIndex = key.indexOf(':')
      const branchId = key.slice(0, separatorIndex)
      const variantId = key.slice(separatorIndex + 1)

      if (variantId === variant.id) {
        stockByBranch[branchId] = quantity
      }
    }

    return {
      id: variant.id,
      productId: variant.product_id,
      name: product?.name ?? 'منتج',
      sku: variant.sku,
      barcode: variant.barcode,
      size: variant.size,
      color: variant.color,
      price: Number(variant.price),
      stockByBranch,
    }
  })

  const exchangeSettlements = settlementRows.filter(
    (settlement) =>
      !allowedBranchIds ||
      allowedBranchIds.includes(settlement.branch_id)
  )

  return {
    sales,
    returns,
    exchangeProducts,
    exchangeSettlements,
  }
}
