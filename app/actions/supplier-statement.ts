
'use server'

import { requireRedaContext } from '@/lib/reda-scope'
import { requireStorePinSession } from '@/lib/store-section-pin'

export type SupplierStatement = {
  supplier: {
    id: string
    name: string
    phone: string | null
    address: string | null
    category: string | null
    notes: string | null
  }
  summary: {
    received_invoice_total: number
    total_paid: number
    advance_paid: number
    unreceived_invoice_total: number
    balance: number
  }
  invoices: Array<{
    id: string
    status: string
    total: number
    amount_paid: number
    remaining: number
    notes: string | null
    created_at: string
    posted_at: string | null
    branch: {
      id: string
      name: string
    }
    payments: Array<{
      id: string
      amount: number
      payment_method: string
      notes: string | null
      created_at: string
    }>
  }>
}

export async function getSupplierStatement(
  supplierId: string
): Promise<SupplierStatement> {
  if (
    typeof supplierId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      supplierId
    )
  ) {
    throw new Error('معرف المورد غير صحيح')
  }

  const context = await requireRedaContext()

  const tokenHash = await requireStorePinSession(context, 'owner')

  if (
    typeof tokenHash !== 'string' ||
    !/^[0-9a-f]{64}$/i.test(tokenHash)
  ) {
    throw new Error('جلسة رمز المالك غير صالحة. أدخل الرمز مرة أخرى.')
  }

  const { data, error } = await context.supabase.rpc(
    'dokkan_get_supplier_statement',
    {
      p_supplier_id: supplierId,
      p_pin_token_hash: tokenHash,
    }
  )

  if (error) {
    console.error('[Supplier Statement] Load failed:', {
      code: error.code,
      message: error.message,
    })

    if (error.message.toLowerCase().includes('not authorized')) {
      throw new Error('ليس لديك صلاحية عرض كشف حساب هذا المورد')
    }

    throw new Error('تعذر تحميل كشف حساب المورد')
  }

  if (
    !data ||
    typeof data !== 'object' ||
    !('supplier' in data) ||
    !('summary' in data) ||
    !('invoices' in data)
  ) {
    throw new Error('بيانات كشف الحساب غير مكتملة')
  }

  return data as SupplierStatement
}
