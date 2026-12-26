'use server'

import { createHash } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import {
  readEmployeeSession,
} from '@/lib/employee-session'
import {
  requireRedaBranch,
  requireRedaContext,
} from '@/lib/reda-scope'
import type { PaymentMethod } from '@/data/models'

type CreateSaleInput = {
  branchId: string
  items: Array<{
    variantId: string
    quantity: number
  }>
  discountPercent: number
  amountPaid: number
  paymentMethod: PaymentMethod
  customerId?: string | null
  notes?: string
  idempotencyKey: string
}

type CreateSaleResult =
  | { ok: true; saleId: string }
  | { ok: false; message: string }

type PosInvoiceItem = {
  name: string
  sku: string | null
  barcode: string | null
  quantity: number
  unitPrice: number
  discount: number
}

type PosInvoice = {
  id: string
  invoiceNumber: string
  createdAt: string
  total: number
  amountPaid: number
  remaining: number
  status: string
  paymentMethod: string
  customerName: string
  branchName: string
  items: PosInvoiceItem[]
}

type PosInvoiceResult =
  | { ok: true; invoice: PosInvoice }
  | { ok: false; message: string }

function normalizeOne<T>(
  value: T | T[] | null | undefined
): T | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

function hashEmployeeToken(token: string): string {
  return createHash('sha256')
    .update(token)
    .digest('hex')
}

/**
 * Supabase/PostgREST errors may be plain objects,
 * not JavaScript Error instances.
 */
function getErrorText(error: unknown): string {
  if (typeof error === 'string') {
    return error.toLowerCase()
  }

  if (error instanceof Error) {
    return error.message.toLowerCase()
  }

  if (typeof error === 'object' && error !== null) {
    const record = error as Record<string, unknown>

    const parts = [
      record.message,
      record.details,
      record.hint,
      record.code,
    ].filter(
      (value): value is string => typeof value === 'string'
    )

    return parts.join(' ').toLowerCase()
  }

  return ''
}

function getSaleErrorMessage(error: unknown) {
  const message = getErrorText(error)

  if (message.includes('insufficient stock')) {
    return 'الكمية المطلوبة أكبر من المخزون المتاح'
  }

  if (
    message.includes('not authorized') ||
    message.includes('employee permission denied') ||
    message.includes('employee permission')
  ) {
    return 'ليس لديك صلاحية تنفيذ عملية البيع'
  }

  if (
    message.includes('employee session required') ||
    message.includes('employee session')
  ) {
    return 'يجب تسجيل دخول الموظف باستخدام الرقم السري أولاً'
  }

  if (
    message.includes('employee branch access denied') ||
    message.includes('invalid employee session')
  ) {
    return 'جلسة الموظف لا تخص هذا الفرع. سجل دخول الموظف على الفرع الصحيح'
  }

  if (message.includes('not authenticated')) {
    return 'انتهت جلسة الدخول، سجل دخولك مرة أخرى'
  }

  if (message.includes('idempotency key conflict')) {
    return 'تعذر تأكيد الفاتورة: مفتاح العملية مستخدم سابقًا مع بيانات مختلفة أو لفاتورة قديمة. حدّث الصفحة وابدأ فاتورة جديدة'
  }

  if (
    message.includes('invalid sale items format') ||
    message.includes('empty sale items')
  ) {
    return 'أضف منتجات صحيحة إلى الفاتورة'
  }

  if (message.includes('invalid customer')) {
    return 'العميل المحدد غير موجود أو غير نشط'
  }

  if (message.includes('invalid payment')) {
    return 'راجع المبلغ المدفوع'
  }

  if (
    message.includes('invalid product') ||
    message.includes('invalid product variant')
  ) {
    return 'أحد المنتجات غير موجود أو غير نشط'
  }

  if (
    message.includes('invalid quantity') ||
    message.includes('invalid sale') ||
    message.includes('duplicate sale item')
  ) {
    return 'راجع بيانات الفاتورة والكميات'
  }

  return 'تعذر حفظ الفاتورة. حاول مرة أخرى'
}

export async function createPosSale(
  input: CreateSaleInput
): Promise<CreateSaleResult> {
  try {
    const context = await requireRedaContext([
      'owner',
      'admin',
      'manager',
      'cashier',
    ])

    if (!input.branchId) {
      return { ok: false, message: 'اختر الفرع أولاً' }
    }

    await requireRedaBranch(input.branchId)

    if (!Array.isArray(input.items) || input.items.length === 0) {
      return { ok: false, message: 'أضف منتجات إلى الفاتورة' }
    }

    if (
      !Number.isFinite(input.discountPercent) ||
      input.discountPercent < 0 ||
      input.discountPercent > 100
    ) {
      return { ok: false, message: 'نسبة الخصم غير صحيحة' }
    }

    if (!Number.isFinite(input.amountPaid) || input.amountPaid < 0) {
      return { ok: false, message: 'المبلغ المدفوع غير صحيح' }
    }

    if (!['cash', 'card', 'transfer'].includes(input.paymentMethod)) {
      return { ok: false, message: 'طريقة الدفع غير صحيحة' }
    }

    if (
      typeof input.idempotencyKey !== 'string' ||
      input.idempotencyKey.trim().length < 8
    ) {
      return { ok: false, message: 'معرّف الفاتورة غير صالح' }
    }

    const seen = new Set<string>()

    for (const item of input.items) {
      if (
        !item.variantId ||
        !Number.isInteger(item.quantity) ||
        item.quantity <= 0
      ) {
        return { ok: false, message: 'راجع المنتجات والكميات' }
      }

      if (seen.has(item.variantId)) {
        return { ok: false, message: 'يوجد منتج مكرر في الفاتورة' }
      }

      seen.add(item.variantId)
    }

    // قراءة جلسة الموظف من Cookie محمية على الخادم فقط.
    const employeeSession = await readEmployeeSession()

    const currentRole = context.membership.role

    const privilegedRoles = [
      'owner',
      'admin',
      'manager',
    ]

    const isPrivileged = privilegedRoles.includes(currentRole)

    let employeeId: string | null = null
    let tokenHash: string | null = null

    // الكاشير لا يستطيع البيع بدون جلسة موظف.
    // وإذا كانت هناك جلسة موظف نشطة، يتم تنفيذ البيع بهويتها
    // حتى لو كان تسجيل الدخول الأساسي للمالك أو المدير.
    if (employeeSession) {
      if (employeeSession.branchId !== input.branchId) {
        return {
          ok: false,
          message: 'جلسة الموظف لا تخص هذا الفرع. سجل دخول الموظف على الفرع الصحيح',
        }
      }

      employeeId = employeeSession.employeeId
      tokenHash = hashEmployeeToken(employeeSession.token)
    } else if (!isPrivileged) {
      return {
        ok: false,
        message: 'يجب تسجيل دخول الموظف باستخدام الرقم السري أولاً',
      }
    }

    const { data, error } = await context.supabase.rpc(
      'dokkan_create_sale_with_employee_permission',
      {
        p_store_id: context.storeId,
        p_branch_id: input.branchId,
        p_items: input.items.map((item) => ({
          variant_id: item.variantId,
          quantity: item.quantity,
          discount: 0,
        })),
        p_discount_percent: input.discountPercent,
        p_amount_paid: input.amountPaid,
        p_payment_method: input.paymentMethod,
        p_customer_id: input.customerId ?? null,
        p_notes: input.notes?.trim() || null,
        p_idempotency_key: input.idempotencyKey.trim(),
        p_employee_id: employeeId,
        p_token_hash: tokenHash,
      }
    )

    if (error) {
      console.error('[POS] Sale RPC failed:', {
        code: error.code,
        message: error.message,
      })

      return {
        ok: false,
        message: getSaleErrorMessage(error),
      }
    }

    if (!data) {
      return {
        ok: false,
        message: 'لم يتم استلام رقم الفاتورة من قاعدة البيانات',
      }
    }

    try {
      revalidatePath('/pos')
      revalidatePath('/dashboard')
      revalidatePath('/sales')
    } catch (refreshError) {
      console.error(
        '[POS] Refresh failed after successful sale:',
        refreshError
      )
    }

    return {
      ok: true,
      saleId: String(data),
    }
  } catch (error) {
    console.error('[POS] Sale action failed:', error)

    return {
      ok: false,
      message: getSaleErrorMessage(error),
    }
  }
}

export async function getPosInvoiceByNumber(
  invoiceNumber: string
): Promise<PosInvoiceResult> {
  try {
    const context = await requireRedaContext([
      'owner',
      'admin',
      'manager',
      'cashier',
    ])

    const normalizedNumber = invoiceNumber.trim().toUpperCase()

    if (!/^INV-[A-F0-9]{8}$/.test(normalizedNumber)) {
      return {
        ok: false,
        message: 'رقم الفاتورة غير صحيح. استخدم الصيغة INV-XXXXXXXX',
      }
    }

    const idPrefix = normalizedNumber.slice(4).toLowerCase()

    // البحث داخل فواتير المتجر فقط، على دفعات حتى لا نفقد
    // الفواتير القديمة بسبب حد أقصى ثابت للنتائج.
    const matches: Array<{
      id: string
      branch_id: string
    }> = []

    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await context.supabase
        .from('dokkan_sales')
        .select('id, branch_id')
        .eq('store_id', context.storeId)
        .order('created_at', { ascending: false })
        .range(offset, offset + pageSize - 1)

      if (error) {
        console.error('[POS] Invoice search failed:', {
          code: error.code,
          message: error.message,
        })

        return {
          ok: false,
          message: 'تعذر البحث عن الفاتورة حاليًا',
        }
      }

      const rows = data ?? []

      for (const sale of rows) {
        if (
          String(sale.id).toLowerCase().startsWith(idPrefix)
        ) {
          matches.push({
            id: sale.id,
            branch_id: sale.branch_id,
          })
        }
      }

      if (matches.length > 1) {
        return {
          ok: false,
          message: 'رقم الفاتورة غير مميز. يرجى مراجعة إدارة المبيعات',
        }
      }

      if (rows.length < pageSize) {
        break
      }

      offset += pageSize
    }

    if (matches.length === 0) {
      return {
        ok: false,
        message: 'لم يتم العثور على فاتورة بهذا الرقم',
      }
    }

    const matchedSale = matches[0]

    // السماح بمراجعة فاتورة فرع غير نشط، مع استمرار
    // التحقق من أن المستخدم مخول للوصول إلى هذا الفرع.
    await requireRedaBranch(matchedSale.branch_id, {
      activeOnly: false,
    })

    const { data: sale, error: saleError } =
      await context.supabase
        .from('dokkan_sales')
        .select(`
          id,
          store_id,
          branch_id,
          total,
          amount_paid,
          remaining,
          payment_method,
          status,
          created_at,
          dokkan_branches(name),
          dokkan_customers(name),
          dokkan_sale_items(
            quantity,
            unit_price,
            discount,
            dokkan_product_variants(
              sku,
              barcode,
              dokkan_products(name)
            )
          )
        `)
        .eq('id', matchedSale.id)
        .eq('store_id', context.storeId)
        .maybeSingle()

    if (saleError) {
      console.error('[POS] Invoice details failed:', {
        code: saleError.code,
        message: saleError.message,
      })

      return {
        ok: false,
        message: 'تعذر تحميل تفاصيل الفاتورة',
      }
    }

    if (!sale) {
      return {
        ok: false,
        message: 'لم يتم العثور على الفاتورة',
      }
    }

    const branch = normalizeOne(sale.dokkan_branches)
    const customer = normalizeOne(sale.dokkan_customers)

    const items: PosInvoiceItem[] = (
      sale.dokkan_sale_items ?? []
    ).map((item) => {
      const variant = normalizeOne(
        item.dokkan_product_variants
      )

      const product = variant
        ? normalizeOne(variant.dokkan_products)
        : null

      return {
        name: product?.name ?? 'منتج',
        sku: variant?.sku ?? null,
        barcode: variant?.barcode ?? null,
        quantity: Number(item.quantity ?? 0),
        unitPrice: Number(item.unit_price ?? 0),
        discount: Number(item.discount ?? 0),
      }
    })

    return {
      ok: true,
      invoice: {
        id: sale.id,
        invoiceNumber: `INV-${sale.id.slice(0, 8).toUpperCase()}`,
        createdAt: sale.created_at,
        total: Number(sale.total ?? 0),
        amountPaid: Number(sale.amount_paid ?? 0),
        remaining: Number(sale.remaining ?? 0),
        status: sale.status,
        paymentMethod: sale.payment_method,
        customerName: customer?.name ?? 'عميل نقدي',
        branchName: branch?.name ?? '—',
        items,
      },
    }
  } catch (error) {
    console.error('[POS] Invoice lookup action failed:', error)

    return {
      ok: false,
      message: 'تعذر البحث عن الفاتورة أو ليست لديك صلاحية الوصول إليها',
    }
  }
}