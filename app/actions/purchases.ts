
'use server'

import { revalidatePath } from 'next/cache'
import {
  requireRedaBranch,
  requireRedaContext,
  requireRedaPurchase,
} from '@/lib/reda-scope'
import { requireStorePinSession } from '@/lib/store-section-pin'

type PurchaseReceiptItem = {
  purchase_item_id: string
  quantity: number
}

async function assertStore(
  storeId: string,
  branchId?: string
) {
  const context = await requireRedaContext()

  if (!storeId || storeId !== context.storeId) {
    throw new Error('STORE_ACCESS_DENIED')
  }

  if (branchId) {
    await requireRedaBranch(branchId)
  }

  return {
    ...context,
    storeId: context.storeId,
  }
}

async function requirePurchasePin(
  context: Awaited<ReturnType<typeof requireRedaContext>>,
  pinType: 'owner' | 'inventory'
) {
  const tokenHash = await requireStorePinSession(context, pinType)

  if (
    typeof tokenHash !== 'string' ||
    !/^[0-9a-f]{64}$/i.test(tokenHash)
  ) {
    throw new Error('جلسة رمز PIN غير صالحة. أدخل الرمز مرة أخرى.')
  }

  return tokenHash
}

export async function createPurchase(
  storeId: string,
  input: {
    branchId: string
    supplierId: string
    notes: string
    items: Array<{
      variant_id: string
      quantity: number
      unit_cost: number
      discount: number
    }>
  },
  idempotencyKey: string
) {
  if (
    typeof idempotencyKey !== 'string' ||
    !idempotencyKey.trim() ||
    idempotencyKey.length > 200
  ) {
    throw new Error('مفتاح إنشاء الفاتورة غير صالح.')
  }

  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

  if (
    typeof input.supplierId !== 'string' ||
    !uuidPattern.test(input.supplierId)
  ) {
    throw new Error('يجب اختيار مورد صحيح قبل إنشاء فاتورة الشراء.')
  }

  const context = await assertStore(storeId, input.branchId)
  const tokenHash = await requirePurchasePin(context, 'owner')

  const { data, error } = await context.supabase.rpc(
    'dokkan_create_purchase',
    {
      p_store_id: context.storeId,
      p_branch_id: input.branchId,
      p_supplier_id: input.supplierId,
      p_items: input.items,
      p_notes: input.notes || null,
      p_idempotency_key: idempotencyKey.trim(),
      p_pin_token_hash: tokenHash,
    }
  )

  if (error) {
    console.error('[purchase-create]', {
      code: error.code,
    })

    throw new Error(
      error.message.includes('not authorized')
        ? 'لا تملك صلاحية إنشاء فاتورة لهذا المتجر'
        : error.message.includes('idempotency key payload mismatch')
          ? 'بيانات محاولة إنشاء الفاتورة مختلفة. ابدأ محاولة جديدة.'
          : 'تعذر إنشاء فاتورة الشراء'
    )
  }

  revalidatePath('/purchases')

  return data as string
}

/**
 * استلام كميات محددة من أصناف فاتورة الشراء.
 * يتطلب Inventory PIN.
 */
export async function receivePurchase(
  storeId: string,
  purchaseId: string,
  items?: PurchaseReceiptItem[],
  idempotencyKey?: string
): Promise<string> {
  if (!purchaseId) {
    throw new Error('رقم فاتورة الشراء غير صحيح.')
  }

  if (!Array.isArray(items) || items.length === 0) {
    throw new Error(
      'حدد الكميات المراد استلامها لكل صنف أولاً.'
    )
  }

  if (items.length > 500) {
    throw new Error('عدد أصناف الاستلام غير صالح.')
  }

  if (
    typeof idempotencyKey !== 'string' ||
    !idempotencyKey.trim() ||
    idempotencyKey.trim().length > 160
  ) {
    throw new Error('مفتاح محاولة الاستلام غير صالح.')
  }

  const normalizedItems: PurchaseReceiptItem[] = []
  const seenIds = new Set<string>()

  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

  for (const item of items) {
    if (
      !item ||
      typeof item.purchase_item_id !== 'string' ||
      !uuidPattern.test(item.purchase_item_id) ||
      !Number.isFinite(item.quantity) ||
      item.quantity <= 0
    ) {
      throw new Error(
        'توجد كمية أو بيانات صنف غير صحيحة.'
      )
    }

    if (seenIds.has(item.purchase_item_id)) {
      throw new Error(
        'لا يمكن تكرار الصنف نفسه في طلب الاستلام.'
      )
    }

    seenIds.add(item.purchase_item_id)

    normalizedItems.push({
      purchase_item_id: item.purchase_item_id,
      quantity: item.quantity,
    })
  }

  const context = await assertStore(storeId)
  await requireRedaPurchase(purchaseId)

  const tokenHash = await requirePurchasePin(context, 'inventory')

  const { data, error } = await context.supabase.rpc(
    'dokkan_receive_purchase_partial',
    {
      p_purchase_id: purchaseId,
      p_items: normalizedItems,
      p_idempotency_key: idempotencyKey.trim(),
      p_pin_token_hash: tokenHash,
    }
  )

  if (error) {
    console.error('[purchase-partial-receive]', {
      code: error.code,
    })

    const message = error.message || ''

    if (message.includes('not authorized')) {
      throw new Error(
        'لا تملك صلاحية استلام هذه الفاتورة أو الوصول إلى فرعها.'
      )
    }

    if (
      message.includes('exceeds remaining quantity') ||
      message.includes('invalid receipt quantity')
    ) {
      throw new Error(
        'الكمية المطلوبة أكبر من الكمية المتبقية أو غير صحيحة.'
      )
    }

    if (message.includes('idempotency key conflict')) {
      throw new Error(
        'مفتاح المحاولة مستخدم لعملية استلام مختلفة. ابدأ محاولة جديدة.'
      )
    }

    if (
      message.includes('already fully received') ||
      message.includes('cancelled purchase')
    ) {
      throw new Error(
        'لا يمكن استلام هذه الفاتورة بسبب حالتها الحالية.'
      )
    }

    if (message.includes('invalid purchase item')) {
      throw new Error(
        'أحد الأصناف المحددة لا يتبع فاتورة الشراء هذه.'
      )
    }

    throw new Error(
      'تعذر تسجيل الاستلام. راجع الكميات وحاول مرة أخرى.'
    )
  }

  revalidatePath('/purchases')
  revalidatePath('/suppliers')
  revalidatePath('/inventory')

  return data as string
}

export type PaymentResult = {
  ok: boolean
  message: string
  diagnosticId: string
  paymentId?: string
}

export async function recordSupplierPayment(
  storeId: string,
  purchaseId: string,
  amount: number,
  paymentMethod: string,
  notes: string,
  idempotencyKey: string
): Promise<PaymentResult> {
  const diagnosticId = `pay-${crypto.randomUUID().slice(0, 12)}`

  try {
    if (
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !idempotencyKey.trim() ||
      !['cash', 'card', 'transfer'].includes(paymentMethod)
    ) {
      return {
        ok: false,
        message: 'تحقق من مبلغ الدفعة وطريقة الدفع.',
        diagnosticId,
      }
    }

    const context = await assertStore(storeId)
    await requireRedaPurchase(purchaseId)

    const tokenHash = await requirePurchasePin(context, 'owner')

    const { data, error } = await context.supabase.rpc(
      'dokkan_record_supplier_payment',
      {
        p_purchase_id: purchaseId,
        p_amount: amount,
        payment_method: paymentMethod,
        p_notes: notes || null,
        p_idempotency_key: idempotencyKey,
        p_pin_token_hash: tokenHash,
      }
    )

    if (error) {
      console.error('[phase1-payment]', {
        diagnosticId,
        stage: 'RPC',
        code: error.code,
      })

      const message = error.message || ''

      const userMessage = message.includes('invalid payment')
        ? 'قيمة الدفعة تتجاوز المتبقي أو غير صحيحة.'
        : message.includes('not authorized')
          ? 'لا تملك صلاحية تسجيل دفعة لهذا المتجر.'
          : 'تعذر تسجيل الدفعة. حاول مرة أخرى.'

      return {
        ok: false,
        message: userMessage,
        diagnosticId,
      }
    }

    try {
      revalidatePath('/purchases')
      revalidatePath('/suppliers')
    } catch (error) {
      console.error('[phase1-payment]', {
        diagnosticId,
        stage: 'REFRESH',
        error:
          error instanceof Error
            ? error.name
            : 'unknown',
      })

      return {
        ok: true,
        message: 'تم تسجيل الدفعة، لكن تعذر تحديث القائمة تلقائيًا.',
        diagnosticId,
        paymentId: data as string,
      }
    }

    return {
      ok: true,
      message: 'تم تسجيل دفعة المورد.',
      diagnosticId,
      paymentId: data as string,
    }
  } catch (error) {
    console.error('[phase1-payment]', {
      diagnosticId,
      stage: 'AUTH_OR_TENANT',
      error:
        error instanceof Error
          ? error.name
          : 'unknown',
    })

    return {
      ok: false,
      message: 'تعذر التحقق من الجلسة أو المتجر الحالي.',
      diagnosticId,
    }
  }
}

/**
 * تحميل تفاصيل فاتورة شراء واحدة.
 * يتطلب Owner PIN.
 */
export async function getPurchaseDetailsAction(
  purchaseId: string
) {
  if (!purchaseId) {
    throw new Error('رقم فاتورة الشراء غير صحيح.')
  }

  await requireRedaPurchase(purchaseId)

  const context = await requireRedaContext()
  const tokenHash = await requirePurchasePin(context, 'owner')

  const { data, error } = await context.supabase.rpc(
    'dokkan_get_purchase',
    {
      p_purchase_id: purchaseId,
      p_pin_token_hash: tokenHash,
    }
  )

  if (error) {
    console.error('[purchase-details]', {
      code: error.code,
    })

    throw new Error('تعذر تحميل تفاصيل فاتورة الشراء.')
  }

  if (!data) {
    throw new Error('فاتورة الشراء غير موجودة.')
  }

  return data
}
