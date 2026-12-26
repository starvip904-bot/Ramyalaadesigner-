'use server'

import { createHash } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { requireRedaBranch, requireRedaContext } from '@/lib/reda-scope'
import {
  readEmployeeSession,
  requireEmployeePermission,
} from '@/lib/employee-session'
import type { PaymentMethod } from '@/data/models'

type ReturnItemInput = {
  variantId: string
  quantity: number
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

const paymentMethods: PaymentMethod[] = ['cash', 'card', 'transfer']

function extractErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message.toLowerCase()
  }

  if (error && typeof error === 'object') {
    const value = error as {
      message?: unknown
      details?: unknown
      hint?: unknown
    }

    return [
      value.message,
      value.details,
      value.hint,
    ]
      .filter((part): part is string => typeof part === 'string')
      .join(' ')
      .toLowerCase()
  }

  return typeof error === 'string' ? error.toLowerCase() : ''
}

function getReturnErrorMessage(error: unknown): string {
  const message = extractErrorMessage(error)

  if (
    message.includes('open the cash day') ||
    message.includes('cash day is not open') ||
    message.includes('no open cash day') ||
    message.includes('cash day not found') ||
    message.includes('cash drawer is not open') ||
    message.includes('daily cash is not open')
  ) {
    return 'يجب فتح يومية النقدية لهذا الفرع أولًا قبل تنفيذ المرتجع أو الاستبدال.'
  }

  if (
    message.includes('employee permission denied') ||
    message.includes('employee session') ||
    message.includes('permission denied') ||
    message.includes('not authorized') ||
    message.includes('not allowed')
  ) {
    return 'ليس لديك صلاحية تنفيذ هذه العملية على هذا الفرع.'
  }

  if (
    message.includes('not authenticated') ||
    message.includes('unauthorized') ||
    message.includes('jwt expired')
  ) {
    return 'انتهت جلسة الدخول، سجل دخولك مرة أخرى.'
  }

  if (
    message.includes('sale not found') ||
    message.includes('invoice not found')
  ) {
    return 'الفاتورة غير موجودة أو لم تعد متاحة.'
  }

  if (
    message.includes('sale already returned') ||
    message.includes('already fully returned')
  ) {
    return 'هذه الفاتورة تم إرجاعها بالكامل.'
  }

  if (
    message.includes('sale branch mismatch') ||
    message.includes('branch mismatch')
  ) {
    return 'الفرع المرتبط بالفاتورة لا يطابق الفرع المحدد للعملية.'
  }

  if (message.includes('item not found in sale')) {
    return 'أحد المنتجات غير موجود في الفاتورة الأصلية.'
  }

  if (
    message.includes('return quantity exceeds available quantity') ||
    message.includes('return quantity exceeds sold quantity') ||
    message.includes('return quantity exceeds')
  ) {
    return 'الكمية المطلوبة أكبر من الكمية المتبقية القابلة للمرتجع.'
  }

  if (message.includes('invalid return quantity')) {
    return 'كمية المرتجع غير صحيحة. راجع الكمية المدخلة.'
  }

  if (message.includes('invalid return item')) {
    return 'بيانات أحد أصناف المرتجع غير صحيحة. راجع الصنف والكمية.'
  }

  if (message.includes('invalid replacement item')) {
    return 'بيانات أحد الأصناف البديلة غير صحيحة. راجع الصنف والكمية.'
  }

  if (message.includes('invalid product variant')) {
    return 'أحد خيارات المنتج غير صالح أو لم يعد متاحًا.'
  }

  if (message.includes('invalid exchange product')) {
    return 'أحد المنتجات البديلة غير صالح أو لم يعد متاحًا.'
  }

  if (
    message.includes('insufficient replacement stock') ||
    message.includes('insufficient stock')
  ) {
    return 'الكمية المتاحة من الصنف البديل غير كافية في هذا الفرع.'
  }

  if (
    message.includes('replacement item not found') ||
    message.includes('variant not found')
  ) {
    return 'أحد الأصناف البديلة غير موجود أو لم يعد متاحًا.'
  }

  if (message.includes('invalid refund method')) {
    return 'طريقة رد المبلغ غير صحيحة. اختر طريقة دفع معتمدة.'
  }

  if (message.includes('invalid exchange settlement method')) {
    return 'طريقة تسوية فرق السعر غير صحيحة. اختر طريقة دفع معتمدة.'
  }

  if (message.includes('exchange settlement method required')) {
    return 'حدد طريقة تحصيل أو رد فرق السعر لإتمام الاستبدال.'
  }

  if (message.includes('refund method required')) {
    return 'طريقة رد المبلغ مطلوبة لإتمام عملية المرتجع.'
  }

  if (message.includes('return amount exceeds remaining sale value')) {
    return 'قيمة المرتجع تتجاوز القيمة المتبقية من الفاتورة.'
  }

  if (message.includes('refund exceeds paid amount')) {
    return 'مبلغ الاسترداد أكبر من المبلغ الذي تم دفعه بالفعل.'
  }

  if (message.includes('return amount exceeds')) {
    return 'قيمة المرتجع تتجاوز المبلغ المسموح به لهذه الفاتورة.'
  }

  if (message.includes('existing exchange settlement mismatch')) {
    return 'بيانات تسوية فرق السعر لا تطابق عملية الاستبدال الحالية.'
  }

  if (message.includes('unexpected exchange settlement')) {
    return 'حدث تعارض في تسوية فرق السعر. راجع بيانات عملية الاستبدال.'
  }

  if (
    message.includes('idempotency key reused with different return items') ||
    message.includes('idempotency key reused with different return details')
  ) {
    return 'تم استخدام معرّف العملية سابقًا مع بيانات مرتجع مختلفة. لا تنشئ عملية جديدة قبل مراجعة العملية السابقة.'
  }

  if (
    message.includes('idempotency key reused with different exchange items') ||
    message.includes('idempotency key reused with different exchange details')
  ) {
    return 'تم استخدام معرّف العملية سابقًا مع بيانات استبدال مختلفة. لا تنشئ عملية جديدة قبل مراجعة العملية السابقة.'
  }

  if (message.includes('idempotency key already used')) {
    return 'معرّف العملية مستخدم بالفعل. أعد المحاولة بنفس العملية ولا تنشئ عملية جديدة.'
  }

  if (
    message.includes('invalid return') ||
    message.includes('invalid exchange') ||
    message.includes('duplicate return item') ||
    message.includes('duplicate exchange item')
  ) {
    return 'راجع بيانات الأصناف والكميات وحالة الأصناف المرتجعة.'
  }

  if (
    message.includes('fetch failed') ||
    message.includes('network') ||
    message.includes('timeout') ||
    message.includes('connection')
  ) {
    return 'حدثت مشكلة في الاتصال. تحقق من الإنترنت ثم أعد المحاولة بنفس العملية.'
  }

  return 'تعذر تنفيذ العملية بسبب خطأ غير متوقع. حاول مرة أخرى، وإذا استمرت المشكلة تواصل مع الدعم.'
}

function revalidateReturnPages() {
  revalidatePath('/returns')
  revalidatePath('/sales')
  revalidatePath('/inventory')
  revalidatePath('/dashboard')
  revalidatePath('/reports')
}

function validateItems(items: ReturnItemInput[]) {
  if (!Array.isArray(items) || items.length === 0) {
    return 'اختر صنفًا واحدًا على الأقل'
  }

  const seen = new Set<string>()

  for (const item of items) {
    if (
      !item.variantId ||
      !Number.isFinite(item.quantity) ||
      item.quantity <= 0 ||
      item.quantity > 1000000
    ) {
      return 'راجع الأصناف والكميات'
    }

    if (seen.has(item.variantId)) {
      return 'يوجد صنف مكرر في البيانات'
    }

    if (
      item.itemCondition != null &&
      !['sellable', 'damaged'].includes(item.itemCondition)
    ) {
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
    item_condition: item.itemCondition ?? 'sellable',
  }))
}

function validateCommonInput(input: {
  saleId: string
  branchId: string
  idempotencyKey: string
  notes?: string
}) {
  if (!input.saleId || !input.branchId) {
    return 'بيانات الفاتورة غير مكتملة'
  }

  if (
    typeof input.idempotencyKey !== 'string' ||
    input.idempotencyKey.trim().length < 8 ||
    input.idempotencyKey.trim().length > 120
  ) {
    return 'معرّف العملية غير صالح'
  }

  if (input.notes && input.notes.length > 1000) {
    return 'الملاحظات أطول من الحد المسموح'
  }

  return null
}

/**
 * تجهيز هوية الموظف ورمز الجلسة لدالة الحماية في قاعدة البيانات.
 *
 * في حالة المالك أو المدير بدون جلسة موظف:
 * ترسل هوية الموظف والرمز بقيمة null.
 *
 * في حالة الموظف:
 * يتم التحقق من صلاحية المرتجعات والفرع،
 * ثم إرسال بصمة الرمز فقط إلى قاعدة البيانات.
 */
async function getReturnAuthorization(
  context: Awaited<ReturnType<typeof requireRedaContext>>,
  branchId: string
) {
  const session = await readEmployeeSession()

  if (!session) {
    return {
      employeeId: null,
      tokenHash: null,
    }
  }

  const employee = await requireEmployeePermission(
    context as Parameters<typeof requireEmployeePermission>[0],
    'returns',
    branchId
  )

  const tokenHash = createHash('sha256')
    .update(session.token)
    .digest('hex')

  return {
    employeeId: employee.employeeId,
    tokenHash,
  }
}

/**
 * تنفيذ المرتجع مباشرة أمام العميل.
 * يتم التحقق من صلاحية الموظف داخل قاعدة البيانات.
 */
export async function createSaleReturn(
  input: CreateSaleReturnInput
): Promise<ReturnActionResult> {
  try {
    const context = await requireRedaContext([
      'owner',
      'admin',
      'manager',
      'cashier',
    ])

    const commonError = validateCommonInput(input)

    if (commonError) {
      return { ok: false, message: commonError }
    }

    await requireRedaBranch(input.branchId)

    const itemsError = validateItems(input.items)

    if (itemsError) {
      return { ok: false, message: itemsError }
    }

    if (
      input.refundMethod != null &&
      !paymentMethods.includes(input.refundMethod)
    ) {
      return {
        ok: false,
        message: 'طريقة رد المبلغ غير صحيحة',
      }
    }

    const authorization = await getReturnAuthorization(
      context,
      input.branchId
    )

    const { data, error } = await context.supabase.rpc(
      'dokkan_process_sale_return_with_employee_permission',
      {
        p_sale_id: input.saleId,
        p_items: mapReturnItems(input.items),
        p_refund_method: input.refundMethod ?? null,
        p_notes: input.notes?.trim() || null,
        p_idempotency_key: input.idempotencyKey.trim(),
        p_employee_id: authorization.employeeId,
        p_token_hash: authorization.tokenHash,
      }
    )

    if (error) {
      console.error('[Returns] Protected return RPC failed:', {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
      })

      return {
        ok: false,
        message: getReturnErrorMessage(error),
        retryable: !error.code,
      }
    }

    if (!data) {
      return {
        ok: false,
        message: 'لم يتم استلام رقم عملية المرتجع.',
        retryable: true,
      }
    }

    try {
      revalidateReturnPages()
    } catch (refreshError) {
      console.error(
        '[Returns] Refresh failed after protected return:',
        refreshError
      )
    }

    return {
      ok: true,
      requestId: String(data),
    }
  } catch (error) {
    console.error('[Returns] Protected return action failed:', error)

    return {
      ok: false,
      message: getReturnErrorMessage(error),
      retryable: true,
    }
  }
}

/**
 * تنفيذ الاستبدال مباشرة أمام العميل.
 * يتم التحقق من صلاحية الموظف والمخزون وفرق السعر داخل قاعدة البيانات.
 */
export async function createSaleExchange(
  input: CreateSaleExchangeInput
): Promise<ReturnActionResult> {
  try {
    const context = await requireRedaContext([
      'owner',
      'admin',
      'manager',
      'cashier',
    ])

    const commonError = validateCommonInput(input)

    if (commonError) {
      return { ok: false, message: commonError }
    }

    await requireRedaBranch(input.branchId)

    const returnItemsError = validateItems(input.returnItems)

    if (returnItemsError) {
      return {
        ok: false,
        message: 'أصناف المرتجع: ' + returnItemsError,
      }
    }

    const exchangeItemsError = validateItems(input.exchangeItems)

    if (exchangeItemsError) {
      return {
        ok: false,
        message: 'أصناف البديل: ' + exchangeItemsError,
      }
    }

    if (
      input.settlementMethod != null &&
      !paymentMethods.includes(input.settlementMethod)
    ) {
      return {
        ok: false,
        message: 'طريقة تسوية فرق السعر غير صحيحة',
      }
    }

    const authorization = await getReturnAuthorization(
      context,
      input.branchId
    )

    const { data, error } = await context.supabase.rpc(
      'dokkan_process_sale_exchange_with_employee_permission',
      {
        p_sale_id: input.saleId,
        p_return_items: mapReturnItems(input.returnItems),
        p_exchange_items: input.exchangeItems.map((item) => ({
          variant_id: item.variantId,
          quantity: item.quantity,
        })),
        p_settlement_method: input.settlementMethod ?? null,
        p_notes: input.notes?.trim() || null,
        p_idempotency_key: input.idempotencyKey.trim(),
        p_employee_id: authorization.employeeId,
        p_token_hash: authorization.tokenHash,
      }
    )

    if (error) {
      console.error('[Returns] Protected exchange RPC failed:', {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
      })

      return {
        ok: false,
        message: getReturnErrorMessage(error),
        retryable: !error.code,
      }
    }

    if (!data) {
      return {
        ok: false,
        message: 'لم يتم استلام رقم عملية الاستبدال.',
        retryable: true,
      }
    }

    try {
      revalidateReturnPages()
    } catch (refreshError) {
      console.error(
        '[Returns] Refresh failed after protected exchange:',
        refreshError
      )
    }

    return {
      ok: true,
      requestId: String(data),
    }
  } catch (error) {
    console.error('[Returns] Protected exchange action failed:', error)

    return {
      ok: false,
      message: getReturnErrorMessage(error),
      retryable: true,
    }
  }
}