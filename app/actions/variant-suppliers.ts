'use server'

import { revalidatePath } from 'next/cache'
import { requireRedaContext } from '@/lib/reda-scope'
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

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function validateUuid(value: string, message: string) {
  if (!UUID_PATTERN.test(value)) {
    throw new Error(message)
  }
}

function validatePinTokenHash(value: string) {
  if (!/^[0-9a-f]{64}$/i.test(value)) {
    throw new Error('انتهت جلسة PIN. أدخل الرمز مرة أخرى.')
  }
}

function requireOwner(context: Awaited<ReturnType<typeof requireRedaContext>>) {
  if (context.membership.role !== 'owner') {
    throw new Error('إدارة تكاليف الموردين متاحة للمالك فقط.')
  }
}

function revalidateSupplierPaths() {
  revalidatePath('/products')
  revalidatePath('/inventory')
  revalidatePath('/suppliers')
}

export type VariantSupplier = {
  supplier_id: string
  supplier_name: string
  supplier_phone: string | null
  unit_cost: number | null
  is_default: boolean
  created_at: string
  updated_at: string
}

/**
 * قراءة الموردين المرتبطين بمتغير محدد.
 * قاعدة البيانات تعيد unit_cost للمالك فقط، وتعيد NULL لباقي الأدوار.
 */
export async function listVariantSuppliersAction(
  variantId: string
): Promise<VariantSupplier[]> {
  validateUuid(variantId, 'المتغير المحدد غير صحيح.')

  const context = await requireRedaContext()
  await requireProductInventoryPermission(context)
  const pinTokenHash = await requireStorePinSession(
    context,
    'inventory'
  )

  validatePinTokenHash(pinTokenHash)

  const { data, error } = await context.supabase.rpc(
    'dokkan_list_variant_suppliers',
    {
      p_variant_id: variantId,
      p_pin_token_hash: pinTokenHash,
    }
  )

  if (error) {
    throw new Error('تعذر تحميل الموردين المرتبطين بهذا المتغير.')
  }

  if (!Array.isArray(data)) {
    return []
  }

  return data.map((item: Record<string, unknown>) => ({
    supplier_id: String(item.supplier_id),
    supplier_name: String(item.supplier_name ?? ''),
    supplier_phone:
      typeof item.supplier_phone === 'string'
        ? item.supplier_phone
        : null,
    unit_cost:
      item.unit_cost === null || item.unit_cost === undefined
        ? null
        : Number(item.unit_cost),
    is_default: Boolean(item.is_default),
    created_at: String(item.created_at ?? ''),
    updated_at: String(item.updated_at ?? ''),
  }))
}

/**
 * إضافة مورد إلى متغير أو تعديل تكلفة توريده
 * أو تعيينه كمورد افتراضي. المالك فقط.
 */
export async function setVariantSupplierAction(input: {
  variantId: string
  supplierId: string
  unitCost: number
  isDefault?: boolean
}) {
  validateUuid(input.variantId, 'المتغير المحدد غير صحيح.')
  validateUuid(input.supplierId, 'المورد المحدد غير صحيح.')

  const unitCost = Number(input.unitCost)

  if (!Number.isFinite(unitCost) || unitCost < 0) {
    throw new Error('أدخل تكلفة توريد صحيحة لا تقل عن صفر.')
  }

  const context = await requireRedaContext()
  await requireProductInventoryPermission(context)
  requireOwner(context)

  const pinTokenHash = await requireStorePinSession(
    context,
    'inventory'
  )

  validatePinTokenHash(pinTokenHash)

  const { data, error } = await context.supabase.rpc(
    'dokkan_set_variant_supplier',
    {
      p_variant_id: input.variantId,
      p_supplier_id: input.supplierId,
      p_unit_cost: unitCost,
      p_pin_token_hash: pinTokenHash,
      p_is_default: Boolean(input.isDefault),
    }
  )

  if (error) {
    if (error.code === '23505') {
      throw new Error(
        'تعذر تعيين المورد الافتراضي. حدّث الصفحة وحاول مرة أخرى.'
      )
    }

    throw new Error(
      'تعذر حفظ ربط المورد. تأكد من صلاحية العملية وجلسة PIN.'
    )
  }

  revalidateSupplierPaths()

  return {
    ok: true,
    linkId: data as string,
  }
}

/**
 * حذف مورد من متغير. يتطلب جلسة Inventory PIN.
 */
export async function removeVariantSupplierAction(input: {
  variantId: string
  supplierId: string
}) {
  validateUuid(input.variantId, 'المتغير المحدد غير صحيح.')
  validateUuid(input.supplierId, 'المورد المحدد غير صحيح.')

  const context = await requireRedaContext()
  await requireProductInventoryPermission(context)
  const pinTokenHash = await requireStorePinSession(
    context,
    'inventory'
  )

  validatePinTokenHash(pinTokenHash)

  const { error } = await context.supabase.rpc(
    'dokkan_remove_variant_supplier',
    {
      p_variant_id: input.variantId,
      p_supplier_id: input.supplierId,
      p_pin_token_hash: pinTokenHash,
    }
  )

  if (error) {
    throw new Error(
      'تعذر حذف المورد. تأكد من صلاحية العملية وجلسة PIN.'
    )
  }

  revalidateSupplierPaths()

  return {
    ok: true,
  }
}