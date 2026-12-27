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

type VariantInput = {
  id?: string
  sku: string
  barcode?: string
  size?: string
  color?: string
  price: number
  cost: number
  wholesalePrice?: number
}

function generateSku() {
  return `SKU-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`
}

function generateBarcode() {
  const body = `20${randomInt(0, 10_000_000_000)
    .toString()
    .padStart(10, '0')}`

  let sum = 0

  for (let index = 0; index < body.length; index++) {
    sum += Number(body[index]) * (index % 2 === 0 ? 1 : 3)
  }

  return `${body}${(10 - (sum % 10)) % 10}`
}

export async function saveProductWithSupplierAndVariantsAction(input: {
  id: string
  name: string
  category: string
  brand?: string
  status: 'active' | 'inactive'
  supplierId: string
  branchId?: string
  variants: VariantInput[]
}) {
  const context = await requireRedaContext()
  await requireProductInventoryPermission(context, input.branchId)
  const pinTokenHash = await requireStorePinSession(context, 'inventory')

  if (
    !input.id ||
    !input.name.trim() ||
    !input.category.trim() ||
    !input.supplierId ||
    !Array.isArray(input.variants) ||
    input.variants.length === 0 ||
    input.variants.length > 200
  ) {
    throw new Error('راجع بيانات المنتج والمورد والمتغيرات.')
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
    const price = Number(variant.price)
    const cost = Number(variant.cost)
    const wholesalePrice =
      variant.wholesalePrice === undefined ||
      variant.wholesalePrice === null
        ? 0
        : Number(variant.wholesalePrice)

    if (
      !Number.isFinite(price) ||
      !Number.isFinite(cost) ||
      !Number.isFinite(wholesalePrice) ||
      price < 0 ||
      cost < 0 ||
      wholesalePrice < 0
    ) {
      throw new Error(
        'راجع سعر البيع والتكلفة وسعر الجملة لكل متغير.'
      )
    }

    return {
      ...(variant.id ? { id: variant.id } : {}),
      sku: variant.sku.trim() || generateSku(),
      barcode: variant.barcode?.trim() || generateBarcode(),
      size: variant.size?.trim() || '',
      color: variant.color?.trim() || '',
      price,
      cost,
      wholesale_price: wholesalePrice,
    }
  })

  const { error } = await context.supabase.rpc(
    'dokkan_save_product_with_supplier_and_variants_with_wholesale',
    {
      p_product_id: input.id,
      p_product_name: input.name.trim(),
      p_product_category: input.category.trim(),
      p_product_brand: input.brand?.trim() || null,
      p_product_status: input.status,
      p_supplier_id: input.supplierId,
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

  revalidatePath('/products')
  revalidatePath('/inventory')
  revalidatePath('/suppliers')
  revalidatePath('/purchases')
}