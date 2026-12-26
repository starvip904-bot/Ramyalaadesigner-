'use server'

import { randomInt, randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import {
  requireRedaBranch,
  requireRedaContext,
} from '@/lib/reda-scope'
import { requireStorePinSession } from '@/lib/store-section-pin'
import {
  readEmployeeSession,
  requireEmployeePermission,
} from '@/lib/employee-session'

async function requireProductInventoryPermission(
  context: Awaited<ReturnType<typeof requireRedaContext>>,
  expectedBranchId?: string
) {
  const employeeSession = await readEmployeeSession()

  if (!employeeSession) return

  await requireEmployeePermission(
    context,
    'products_inventory',
    expectedBranchId || employeeSession.branchId
  )
}

async function getAuthorizedStore(storeId: string) {
  const context = await requireRedaContext()

  if (!storeId || storeId !== context.storeId) {
    throw new Error('STORE_ACCESS_DENIED')
  }

  return context
}

function generateVariantSku() {
  return `SKU-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`
}

function generateVariantBarcode() {
  const body = `20${randomInt(0, 10_000_000_000)
    .toString()
    .padStart(10, '0')}`

  let sum = 0

  for (let index = 0; index < body.length; index++) {
    sum += Number(body[index]) * (index % 2 === 0 ? 1 : 3)
  }

  const checkDigit = (10 - (sum % 10)) % 10

  return `${body}${checkDigit}`
}

function validateQuantity(quantity: number) {
  const value = Number(quantity)

  if (!Number.isFinite(value) || value < 0) {
    throw new Error('راجع الكمية المدخلة.')
  }

  return value
}

function validateVariantPrices(
  price: number,
  cost: number,
  wholesalePrice: number = 0
) {
  const normalizedPrice = Number(price)
  const normalizedCost = Number(cost)
  const normalizedWholesalePrice = Number(wholesalePrice)

  if (
    !Number.isFinite(normalizedPrice) ||
    !Number.isFinite(normalizedCost) ||
    !Number.isFinite(normalizedWholesalePrice) ||
    normalizedPrice < 0 ||
    normalizedCost < 0 ||
    normalizedWholesalePrice < 0
  ) {
    throw new Error(
      'راجع سعر البيع والتكلفة وسعر الجملة لكل متغير.'
    )
  }

  return {
    price: normalizedPrice,
    cost: normalizedCost,
    wholesalePrice: normalizedWholesalePrice,
  }
}

function normalizeVariant(variant: ProductVariantInput) {
  const { price, cost, wholesalePrice } =
    validateVariantPrices(
      variant.price,
      variant.cost,
      variant.wholesalePrice
    )

  return {
    sku: variant.sku.trim() || generateVariantSku(),
    barcode: variant.barcode?.trim() || generateVariantBarcode(),
    size: variant.size?.trim() || null,
    color: variant.color?.trim() || null,
    price,
    cost,
    wholesale_price: wholesalePrice,
  }
}

function revalidateProductPaths() {
  revalidatePath('/products')
  revalidatePath('/inventory')
  revalidatePath('/suppliers')
  revalidatePath('/purchases')
}

export async function createProductAction(input: {
  storeId: string
  name: string
  category: string
  brand?: string
  sku: string
  barcode?: string
  size?: string
  color?: string
  price: number
  cost: number
}) {
  const context = await getAuthorizedStore(input.storeId)
  await requireProductInventoryPermission(context)
  const pinTokenHash = await requireStorePinSession(context, 'inventory')

  const sku = input.sku.trim() || generateVariantSku()
  const barcode = input.barcode?.trim() || generateVariantBarcode()

  const { data, error } = await context.supabase.rpc(
    'dokkan_create_product',
    {
      target_store_id: context.storeId,
      product_name: input.name.trim(),
      product_category: input.category.trim(),
      product_brand: input.brand?.trim() || null,
      variant_sku: sku,
      variant_barcode: barcode,
      variant_size: input.size?.trim() || null,
      variant_color: input.color?.trim() || null,
      variant_price: input.price,
      variant_cost: input.cost,
      p_pin_token_hash: pinTokenHash,
    }
  )

  if (error) {
    if (error.code === '23505') {
      throw new Error('كود SKU أو الباركود مستخدم بالفعل. حاول مرة أخرى.')
    }

    throw new Error(error.message)
  }

  revalidateProductPaths()

  return data as string
}

export type ProductVariantInput = {
  sku: string
  barcode?: string
  size?: string
  color?: string
  price: number
  cost: number
  wholesalePrice?: number
}

export type ProductVariantWithQuantityInput =
  ProductVariantInput & {
    quantity: number
  }

export async function createProductWithVariantsAction(input: {
  storeId: string
  name: string
  category: string
  brand?: string
  variants: ProductVariantInput[]
}) {
  const context = await getAuthorizedStore(input.storeId)
  await requireProductInventoryPermission(context)
  const pinTokenHash = await requireStorePinSession(context, 'inventory')

  if (
    !input.name.trim() ||
    !input.category.trim() ||
    !Array.isArray(input.variants) ||
    input.variants.length === 0 ||
    input.variants.length > 200
  ) {
    throw new Error('بيانات المنتج أو المتغيرات غير مكتملة.')
  }

  const variants = input.variants.map(normalizeVariant)

  const { data, error } = await context.supabase.rpc(
    'dokkan_create_product_with_variants',
    {
      target_store_id: context.storeId,
      product_name: input.name.trim(),
      product_category: input.category.trim(),
      product_brand: input.brand?.trim() || null,
      variants,
      p_pin_token_hash: pinTokenHash,
    }
  )

  if (error) {
    if (error.code === '23505') {
      throw new Error('يوجد SKU أو باركود مكرر. حاول الحفظ مرة أخرى.')
    }

    throw new Error(error.message)
  }

  revalidateProductPaths()

  return data as string
}

/**
 * إنشاء منتج جديد مع المورد والفرع والكميات الأولية.
 * الكميات تحفظ تلقائيًا في سجل المخزون.
 */
export async function createProductWithStockAction(input: {
  storeId: string
  branchId: string
  supplierId: string
  name: string
  category: string
  brand?: string
  variants: ProductVariantWithQuantityInput[]
}) {
  const context = await getAuthorizedStore(input.storeId)
  await requireProductInventoryPermission(context, input.branchId)
  const pinTokenHash = await requireStorePinSession(context, 'inventory')

  await requireRedaBranch(input.branchId)

  if (
    !input.name.trim() ||
    !input.category.trim() ||
    !input.supplierId ||
    !Array.isArray(input.variants) ||
    input.variants.length === 0 ||
    input.variants.length > 200
  ) {
    throw new Error('راجع بيانات المنتج والمورد والمتغيرات.')
  }

  const variants = input.variants.map((variant) => {
    const normalized = normalizeVariant(variant)

    return {
      ...normalized,
      quantity: validateQuantity(variant.quantity),
    }
  })

  const { data, error } = await context.supabase.rpc(
    'dokkan_create_product_with_stock_with_wholesale',
    {
      p_store_id: context.storeId,
      p_branch_id: input.branchId,
      p_supplier_id: input.supplierId,
      p_product_name: input.name.trim(),
      p_product_category: input.category.trim(),
      p_product_brand: input.brand?.trim() || null,
      p_variants: variants,
      p_pin_token_hash: pinTokenHash,
    }
  )

  if (error) {
    if (error.code === '23505') {
      throw new Error('يوجد SKU أو باركود مكرر. راجع بيانات المتغيرات.')
    }

    throw new Error(error.message)
  }

  revalidateProductPaths()

  return data as string
}

export async function updateProductVariantAction(
  input: { id: string } & ProductVariantInput
) {
  const context = await requireRedaContext()
  await requireProductInventoryPermission(context)
  const pinTokenHash = await requireStorePinSession(context, 'inventory')

  const { price, cost, wholesalePrice } =
    validateVariantPrices(
      input.price,
      input.cost,
      input.wholesalePrice
    )

  const { error } = await context.supabase.rpc(
    'dokkan_update_product_variant_with_wholesale',
    {
      target_variant_id: input.id,
      variant_sku: input.sku.trim() || generateVariantSku(),
      variant_barcode: input.barcode?.trim() || generateVariantBarcode(),
      variant_size: input.size?.trim() || null,
      variant_color: input.color?.trim() || null,
      variant_price: price,
      variant_cost: cost,
      variant_wholesale_price: wholesalePrice,
      p_pin_token_hash: pinTokenHash,
    }
  )

  if (error) {
    if (error.code === '23505') {
      throw new Error('كود SKU أو الباركود مستخدم بالفعل.')
    }

    throw new Error(error.message)
  }

  revalidateProductPaths()
}

export async function updateProductAction(input: {
  id: string
  name: string
  category: string
  brand?: string
  status: 'active' | 'inactive'
}) {
  const context = await requireRedaContext()
  await requireProductInventoryPermission(context)
  const pinTokenHash = await requireStorePinSession(context, 'inventory')

  const { error } = await context.supabase.rpc(
    'dokkan_update_product',
    {
      target_product_id: input.id,
      product_name: input.name.trim(),
      product_category: input.category.trim(),
      product_brand: input.brand?.trim() || null,
      product_status: input.status,
      p_pin_token_hash: pinTokenHash,
    }
  )

  if (error) throw new Error(error.message)

  revalidateProductPaths()
}

/**
 * حفظ بيانات المنتج وكل متغيراته في عملية واحدة.
 * أي خطأ يؤدي إلى إلغاء العملية بالكامل داخل قاعدة البيانات.
 */
export async function saveProductWithVariantsAction(input: {
  id: string
  name: string
  category: string
  brand?: string
  status: 'active' | 'inactive'
  branchId?: string
  variants: Array<
    ProductVariantInput & {
      id?: string
    }
  >
}) {
  const context = await requireRedaContext()
  await requireProductInventoryPermission(context, input.branchId)
  const pinTokenHash = await requireStorePinSession(context, 'inventory')

  if (
    !input.id ||
    !input.name.trim() ||
    !input.category.trim() ||
    !Array.isArray(input.variants) ||
    input.variants.length === 0 ||
    input.variants.length > 200
  ) {
    throw new Error('بيانات المنتج أو المتغيرات غير مكتملة.')
  }

  const hasNewVariants = input.variants.some(
    (variant) => !variant.id
  )

  if (hasNewVariants) {
    if (!input.branchId) {
      throw new Error('اختر فرعًا لإضافة المتغير الجديد.')
    }

    await requireRedaBranch(input.branchId)
  }

  const variants = input.variants.map((variant) => {
    const normalized = normalizeVariant(variant)

    return {
      ...(variant.id ? { id: variant.id } : {}),
      sku: normalized.sku,
      barcode: normalized.barcode,
      size: normalized.size,
      color: normalized.color,
      price: normalized.price,
      cost: normalized.cost,
      wholesale_price: normalized.wholesale_price,
    }
  })

  const { error } = await context.supabase.rpc(
    'dokkan_save_product_with_variants_with_wholesale',
    {
      p_product_id: input.id,
      p_product_name: input.name.trim(),
      p_product_category: input.category.trim(),
      p_product_brand: input.brand?.trim() || null,
      p_product_status: input.status,
      p_branch_id: input.branchId || null,
      p_variants: variants,
      p_pin_token_hash: pinTokenHash,
    }
  )

  if (error) {
    if (error.code === '23505') {
      throw new Error('كود SKU أو الباركود مستخدم بالفعل.')
    }

    throw new Error(error.message)
  }

  revalidateProductPaths()
}

/**
 * تعديل بيانات المنتج وربطه بمورد.
 */
export async function updateProductWithSupplierAction(input: {
  id: string
  name: string
  category: string
  brand?: string
  status: 'active' | 'inactive'
  supplierId: string
}) {
  const context = await requireRedaContext()
  await requireProductInventoryPermission(context)
  const pinTokenHash = await requireStorePinSession(context, 'inventory')

  if (
    !input.id ||
    !input.name.trim() ||
    !input.category.trim() ||
    !input.supplierId
  ) {
    throw new Error('راجع بيانات المنتج والمورد.')
  }

  const { error } = await context.supabase.rpc(
    'dokkan_update_product_with_supplier',
    {
      p_product_id: input.id,
      p_product_name: input.name.trim(),
      p_product_category: input.category.trim(),
      p_product_brand: input.brand?.trim() || null,
      p_product_status: input.status,
      p_supplier_id: input.supplierId,
      p_pin_token_hash: pinTokenHash,
    }
  )

  if (error) throw new Error(error.message)

  revalidateProductPaths()
}

/**
 * إضافة متغير جديد إلى منتج موجود مع تحديد كميته.
 */
export async function addProductVariantWithStockAction(input: {
  productId: string
  branchId: string
  variant: ProductVariantWithQuantityInput
}) {
  const context = await requireRedaContext()
  await requireProductInventoryPermission(context, input.branchId)
  const pinTokenHash = await requireStorePinSession(context, 'inventory')

  await requireRedaBranch(input.branchId)

  if (!input.productId) {
    throw new Error('المنتج غير محدد.')
  }

  const normalized = normalizeVariant(input.variant)
  const quantity = validateQuantity(input.variant.quantity)

  const { data, error } = await context.supabase.rpc(
    'dokkan_add_product_variant_with_stock',
    {
      p_product_id: input.productId,
      p_branch_id: input.branchId,
      p_variant: {
        ...normalized,
        quantity,
      },
      p_pin_token_hash: pinTokenHash,
    }
  )

  if (error) {
    if (error.code === '23505') {
      throw new Error('كود SKU أو الباركود مستخدم بالفعل.')
    }

    throw new Error(error.message)
  }

  revalidateProductPaths()

  return data as string
}

/**
 * تسجيل رصيد افتتاحي لمتغير مع تكلفة وحدة اختيارية.
 * متوسط التكلفة يُحسب داخل قاعدة البيانات فقط.
 */
export async function recordOpeningStockWithCostAction(input: {
  branchId: string
  variantId: string
  quantity: number
  unitCost?: number
  note?: string
}) {
  const context = await requireRedaContext()
  await requireProductInventoryPermission(context, input.branchId)
  const pinTokenHash = await requireStorePinSession(context, 'inventory')

  await requireRedaBranch(input.branchId)

  if (!input.variantId) {
    throw new Error('المتغير غير محدد.')
  }

  const quantity = Number(input.quantity)
  const unitCost = input.unitCost === undefined
    ? 0
    : Number(input.unitCost)

  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new Error('أدخل كمية افتتاحية صحيحة أكبر من صفر.')
  }

  if (!Number.isFinite(unitCost) || unitCost < 0) {
    throw new Error('أدخل تكلفة وحدة صحيحة لا تقل عن صفر.')
  }

  const { data, error } = await context.supabase.rpc(
    'dokkan_record_opening_stock_with_cost',
    {
      p_branch_id: input.branchId,
      p_variant_id: input.variantId,
      p_quantity: quantity,
      p_unit_cost: unitCost,
      p_note: input.note?.trim() || null,
      p_pin_token_hash: pinTokenHash,
    }
  )

  if (error) {
    const message = error.message || ''

    if (message.includes('opening stock already recorded')) {
      throw new Error('تم تسجيل الرصيد الافتتاحي لهذا المتغير في هذا الفرع من قبل.')
    }

    if (message.includes('opening stock cannot be added')) {
      throw new Error('لا يمكن إضافة رصيد افتتاحي بعد بدء الحركات التشغيلية لهذا المتغير.')
    }

    if (message.includes('not authorized')) {
      throw new Error('ليس لديك صلاحية تسجيل رصيد افتتاحي لهذا الفرع.')
    }

    throw new Error(message)
  }

  revalidateProductPaths()

  return Number(data)
}

/**
 * تحديد الكمية النهائية لمتغير في فرع محدد.
 * قاعدة البيانات تسجل فرق الكمية تلقائيًا.
 */
export async function setVariantBranchStockAction(input: {
  branchId: string
  variantId: string
  quantity: number
  note?: string
}) {
  const context = await requireRedaContext()
  await requireProductInventoryPermission(context, input.branchId)
  const pinTokenHash = await requireStorePinSession(context, 'inventory')

  await requireRedaBranch(input.branchId)

  if (!input.variantId) {
    throw new Error('المتغير غير محدد.')
  }

  const quantity = validateQuantity(input.quantity)

  const { data, error } = await context.supabase.rpc(
    'dokkan_set_variant_branch_stock',
    {
      p_branch_id: input.branchId,
      p_variant_id: input.variantId,
      p_target_quantity: quantity,
      p_note: input.note?.trim() || null,
      p_pin_token_hash: pinTokenHash,
    }
  )

  if (error) {
    throw new Error(
      error.message.includes('insufficient')
        ? 'لا يمكن تقليل الكمية إلى أقل من الرصيد المتاح.'
        : error.message
    )
  }

  revalidateProductPaths()

  return data as number
}

/**
 * الوظيفة القديمة محفوظة للتوافق مع أي شاشة ما زالت تستخدمها.
 */
export async function recordInventoryMovementAction(input: {
  storeId: string
  branchId: string
  variantId: string
  type: 'opening' | 'adjustment'
  quantity: number
}) {
  const context = await getAuthorizedStore(input.storeId)
  await requireProductInventoryPermission(context, input.branchId)
  const pinTokenHash = await requireStorePinSession(context, 'inventory')

  await requireRedaBranch(input.branchId)

  if (
    !Number.isFinite(input.quantity) ||
    input.quantity === 0 ||
    (input.type === 'opening' && input.quantity < 0)
  ) {
    throw new Error('INVALID_INVENTORY_QUANTITY')
  }

  const { error } = await context.supabase.rpc(
    'dokkan_record_inventory_movement',
    {
      target_store_id: context.storeId,
      target_branch_id: input.branchId,
      target_variant_id: input.variantId,
      movement: input.type,
      movement_quantity: input.quantity,
      target_reference_id: null,
      p_pin_token_hash: pinTokenHash,
    }
  )

  if (error) {
    throw new Error(
      error.message.includes('insufficient')
        ? 'Insufficient stock'
        : error.message
    )
  }

  revalidateProductPaths()
}