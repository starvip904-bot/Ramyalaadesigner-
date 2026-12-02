'use server'

import { revalidatePath } from 'next/cache'
import { requireRedaBranch, requireRedaContext } from '@/lib/reda-scope'
import type { PaymentMethod } from '@/data/models'

type ReturnItemInput = {
  variantId: string
  quantity: number
  /** حالة الصنف عند استلامه: صالح للبيع أو تالف. */
  itemCondition?: 'sellable' | 'damaged'
}

type CreateSaleReturnInput = {
  saleId: string
  branchId: string
  items: ReturnItemInput[]
  refundMethod?: PaymentMethod | null
  notes?: string
  idempotencyKey: string
}

type CreateSaleExchangeInput = {
  saleId: string
  branchId: string
  returnItems: ReturnItemInput[]
  exchangeItems: ReturnItemInput[]
  settlementMethod?: PaymentMethod | null
  notes?: string
  idempotencyKey: string
}

type ReturnActionResult =
  | { ok: true; requestId: string }
  | { ok: false; message: string; retryable?: boolean }

type DecideSaleReturnInput = {
  requestId: string
  decision: 'approved' | 'rejected'
  decisionNotes?: string
  settlementMethod?: PaymentMethod | null
}

type DecideSaleReturnResult =
  | { ok: true; returnId: string }
  | { ok: false; message: string; retryable?: boolean }

const paymentMethods: PaymentMethod[] = ['cash', 'card', 'transfer']

function getReturnErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message.toLowerCase() : ''

  if (message.includes('not authorized')) return 'ليس لديك صلاحية تنفيذ هذه العملية على هذا الفرع'
  if (message.includes('not authenticated')) return 'انتهت جلسة الدخول، سجل دخولك مرة أخرى'
  if (message.includes('sale already returned')) return 'هذه الفاتورة تم إرجاعها بالكامل'
  if (message.includes('return quantity exceeds available quantity') || message.includes('return quantity exceeds sold quantity')) {
    return 'الكمية المطلوبة أكبر من الكمية المتبقية القابلة للمرتجع'
  }
  if (message.includes('insufficient replacement stock')) return 'الكمية المتاحة من الصنف البديل غير كافية في هذا الفرع'
  if (message.includes('exchange settlement method required')) return 'حدد طريقة تحصيل أو رد فرق السعر لإتمام الاستبدال'
  if (message.includes('item not found in sale')) return 'أحد المنتجات غير موجود في الفاتورة'
  if (message.includes('refund method required')) return 'طريقة رد المبلغ مطلوبة لإتمام العملية'
  if (message.includes('return request not found') || message.includes('exchange request not found')) {
    return 'طلب المرتجع أو الاستبدال غير موجود أو لم يعد متاحًا'
  }
  if (message.includes('return request already decided') || message.includes('return request already rejected') || message.includes('exchange request already decided')) {
    return 'تم اتخاذ قرار على الطلب من قبل'
  }
  if (message.includes('invalid return') || message.includes('invalid exchange') || message.includes('invalid return quantity') || message.includes('invalid exchange quantity') || message.includes('duplicate return item') || message.includes('duplicate exchange item')) {
    return 'راجع بيانات الأصناف والكميات وحالة الأصناف المرتجعة'
  }
  if (message.includes('return amount exceeds') || message.includes('refund exceeds paid amount')) return 'قيمة المرتجع تتجاوز المبلغ المسموح به'
  if (message.includes('idempotency key already used')) return 'معرّف العملية مستخدم في عملية أخرى، حاول مرة أخرى'
  return 'تعذر تنفيذ العملية حاليًا'
}

function revalidateReturnPages() {
  revalidatePath('/returns')
  revalidatePath('/sales')
  revalidatePath('/inventory')
  revalidatePath('/dashboard')
  revalidatePath('/reports')
}

function validateItems(items: ReturnItemInput[]) {
  if (!Array.isArray(items) || items.length === 0) return 'اختر صنفًا واحدًا على الأقل'

  const seen = new Set<string>()
  for (const item of items) {
    if (!item.variantId || !Number.isFinite(item.quantity) || item.quantity <= 0 || item.quantity > 1000000) {
      return 'راجع الأصناف والكميات'
    }
    if (seen.has(item.variantId)) return 'يوجد صنف مكرر في البيانات'
    if (item.itemCondition != null && !['sellable', 'damaged'].includes(item.itemCondition)) {
      return 'حالة الصنف المرتجع غير صحيحة'
    }
    seen.add(item.variantId)
  }
  return null
}

function mapReturnItems(items: ReturnItemInput[]) {
  return items.map((item) => ({
    variant_id: item.variantId,
    quantity: item.quantity,
    // التوافق المؤقت مع الواجهة الحالية؛ ستضيف الواجهة اختيار الحالة صراحة.
    item_condition: item.itemCondition ?? 'sellable',
  }))
}

function validateCommonInput(input: { saleId: string; branchId: string; idempotencyKey: string; notes?: string }) {
  if (!input.saleId || !input.branchId) return 'بيانات الفاتورة غير مكتملة'
  if (typeof input.idempotencyKey !== 'string' || input.idempotencyKey.trim().length < 8 || input.idempotencyKey.trim().length > 120) {
    return 'معرّف العملية غير صالح'
  }
  if (input.notes && input.notes.length > 1000) return 'الملاحظات أطول من الحد المسموح'
  return null
}

/**
 * تنفيذ المرتجع مباشرة أمام العميل بواسطة الكاشير أو الإدارة.
 * لا ينشئ طلبًا معلّقًا ولا ينتظر موافقة مدير.
 */
export async function createSaleReturn(input: CreateSaleReturnInput): Promise<ReturnActionResult> {
  try {
    const context = await requireRedaContext(['owner', 'admin', 'manager', 'cashier'])
    const commonError = validateCommonInput(input)
    if (commonError) return { ok: false, message: commonError }

    await requireRedaBranch(input.branchId)
    const itemsError = validateItems(input.items)
    if (itemsError) return { ok: false, message: itemsError }

    if (input.refundMethod != null && !paymentMethods.includes(input.refundMethod)) {
      return { ok: false, message: 'طريقة رد المبلغ غير صحيحة' }
    }

    const { data, error } = await context.supabase.rpc('dokkan_process_sale_return', {
      p_sale_id: input.saleId,
      p_items: mapReturnItems(input.items),
      p_refund_method: input.refundMethod ?? null,
      p_notes: input.notes?.trim() || null,
      p_idempotency_key: input.idempotencyKey.trim(),
    })

    if (error) {
      console.error('[Returns] Direct return RPC failed:', { code: error.code, message: error.message })
      return { ok: false, message: getReturnErrorMessage(error), retryable: !error.code }
    }
    if (!data) return { ok: false, message: 'لم يتم استلام رقم عملية المرتجع', retryable: true }

    try { revalidateReturnPages() } catch (refreshError) {
      console.error('[Returns] Refresh failed after direct return:', refreshError)
    }
    return { ok: true, requestId: String(data) }
  } catch (error) {
    console.error('[Returns] Direct return action failed:', error)
    return { ok: false, message: getReturnErrorMessage(error), retryable: true }
  }
}

/**
 * تنفيذ الاستبدال مباشرة أمام العميل.
 * يتم التحقق من المخزون وفرق السعر داخل قاعدة البيانات في معاملة واحدة.
 */
export async function createSaleExchange(input: CreateSaleExchangeInput): Promise<ReturnActionResult> {
  try {
    const context = await requireRedaContext(['owner', 'admin', 'manager', 'cashier'])
    const commonError = validateCommonInput(input)
    if (commonError) return { ok: false, message: commonError }

    await requireRedaBranch(input.branchId)
    const returnItemsError = validateItems(input.returnItems)
    if (returnItemsError) return { ok: false, message: 'أصناف المرتجع: ' + returnItemsError }

    const exchangeItemsError = validateItems(input.exchangeItems)
    if (exchangeItemsError) return { ok: false, message: 'أصناف البديل: ' + exchangeItemsError }

    if (input.settlementMethod != null && !paymentMethods.includes(input.settlementMethod)) {
      return { ok: false, message: 'طريقة تسوية فرق السعر غير صحيحة' }
    }

    const { data, error } = await context.supabase.rpc('dokkan_process_sale_exchange', {
      p_sale_id: input.saleId,
      p_return_items: mapReturnItems(input.returnItems),
      p_exchange_items: input.exchangeItems.map((item) => ({
        variant_id: item.variantId,
        quantity: item.quantity,
      })),
      p_settlement_method: input.settlementMethod ?? null,
      p_notes: input.notes?.trim() || null,
      p_idempotency_key: input.idempotencyKey.trim(),
    })

    if (error) {
      console.error('[Returns] Direct exchange RPC failed:', { code: error.code, message: error.message })
      return { ok: false, message: getReturnErrorMessage(error), retryable: !error.code }
    }
    if (!data) return { ok: false, message: 'لم يتم استلام رقم عملية الاستبدال', retryable: true }

    try { revalidateReturnPages() } catch (refreshError) {
      console.error('[Returns] Refresh failed after direct exchange:', refreshError)
    }
    return { ok: true, requestId: String(data) }
  } catch (error) {
    console.error('[Returns] Direct exchange action failed:', error)
    return { ok: false, message: getReturnErrorMessage(error), retryable: true }
  }
}

/**
 * مسار توافق للطلبات القديمة التي كانت معلّقة قبل تفعيل التنفيذ المباشر.
 * لا يُستخدم في عمليات المرتجع والاستبدال الجديدة.
 */
export async function decideSaleReturn(input: DecideSaleReturnInput): Promise<DecideSaleReturnResult> {
  try {
    if (!input.requestId || !['approved', 'rejected'].includes(input.decision)) {
      return { ok: false, message: 'بيانات القرار غير صحيحة' }
    }
    if (input.decisionNotes && input.decisionNotes.length > 1000) {
      return { ok: false, message: 'ملاحظات القرار أطول من الحد المسموح' }
    }
    if (input.settlementMethod != null && !paymentMethods.includes(input.settlementMethod)) {
      return { ok: false, message: 'طريقة تسوية فرق السعر غير صحيحة' }
    }

    const context = await requireRedaContext(['owner', 'manager'])
    const { data: request, error: requestError } = await context.supabase
      .from('dokkan_sale_return_requests')
      .select('id, branch_id, return_type')
      .eq('id', input.requestId)
      .eq('store_id', context.storeId)
      .maybeSingle()

    if (requestError) {
      console.error('[Returns] Legacy request lookup failed:', requestError)
      return { ok: false, message: 'تعذر التحقق من الطلب', retryable: true }
    }
    if (!request) return { ok: false, message: 'الطلب غير موجود أو ليس ضمن متجرك' }

    await requireRedaBranch(request.branch_id)
    const isExchange = request.return_type === 'exchange'
    const rpcName = isExchange ? 'dokkan_decide_sale_exchange' : 'dokkan_decide_sale_return'
    const rpcArgs = isExchange
      ? {
          p_request_id: input.requestId,
          p_decision: input.decision,
          p_decision_notes: input.decisionNotes?.trim() || null,
          p_settlement_method: input.decision === 'approved' ? input.settlementMethod ?? null : null,
        }
      : {
          p_request_id: input.requestId,
          p_decision: input.decision,
          p_decision_notes: input.decisionNotes?.trim() || null,
        }

    const { data, error } = await context.supabase.rpc(rpcName, rpcArgs)
    if (error) {
      console.error('[Returns] Legacy decision RPC failed:', { code: error.code, message: error.message })
      return { ok: false, message: getReturnErrorMessage(error), retryable: !error.code }
    }
    if (!data) return { ok: false, message: 'لم يتم استلام نتيجة القرار', retryable: true }

    try { revalidateReturnPages() } catch (refreshError) {
      console.error('[Returns] Refresh failed after legacy decision:', refreshError)
    }
    return { ok: true, returnId: String(data) }
  } catch (error) {
    console.error('[Returns] Legacy decision action failed:', error)
    return { ok: false, message: getReturnErrorMessage(error), retryable: true }
  }
}
