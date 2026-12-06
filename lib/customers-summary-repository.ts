import 'server-only'

import { requireRedaContext } from '@/lib/reda-scope'
import { createAdminClient } from '@/lib/supabase/admin'

const PAGE_SIZE = 1000
const ID_BATCH_SIZE = 400

type CustomerSummaryRow = {
  id: string
  name: string
  phone: string | null
  address: string | null
  notes: string | null
  total_orders?: number | null
  total_spent?: number | string | null
  balance?: number | string | null
  status?: string | null
  created_at?: string | null
  net_purchase_total?: number
}

type SaleSummaryRow = {
  id: string
  customer_id: string
  branch_id: string
  total: number | string | null
}

type ReturnSummaryRow = {
  sale_id: string
  return_type: string | null
  refund_amount: number | string | null
  exchange_difference: number | string | null
  exchange_difference_direction: string | null
}

/**
 * حساب المبلغ المسترد فعليًا:
 * - الاسترجاع العادي: refund_amount.
 * - الاستبدال: exchange_difference فقط عندما يكون المتجر قد رد الفرق للعميل.
 * - لا يتم جمع refund_amount مع exchange_difference في الاستبدال.
 */
function getActualRefundAmount(record: ReturnSummaryRow): number {
  if (record.return_type === 'exchange') {
    if (record.exchange_difference_direction !== 'customer_refund') {
      return 0
    }

    return Math.max(0, Number(record.exchange_difference ?? 0))
  }

  return Math.max(0, Number(record.refund_amount ?? 0))
}

/**
 * تحميل جميع فواتير العملاء على دفعات،
 * مع تطبيق نطاق الفروع المسموح بها قبل حساب الإجماليات.
 */
async function loadAllSales(
  admin: ReturnType<typeof createAdminClient>,
  storeId: string,
  customerIds: string[],
  allowedBranchIds: string[] | null
): Promise<SaleSummaryRow[]> {
  const sales: SaleSummaryRow[] = []

  for (
    let batchStart = 0;
    batchStart < customerIds.length;
    batchStart += ID_BATCH_SIZE
  ) {
    const customerIdBatch = customerIds.slice(
      batchStart,
      batchStart + ID_BATCH_SIZE
    )

    let offset = 0

    while (true) {
      let query = admin
        .from('dokkan_sales')
        .select('id, customer_id, branch_id, total')
        .eq('store_id', storeId)
        .in('customer_id', customerIdBatch)
        .order('id', { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1)

      if (allowedBranchIds) {
        query = query.in('branch_id', allowedBranchIds)
      }

      const { data, error } = await query

      if (error) {
        console.error(
          '[Customers Summary] Failed to load sales:',
          error
        )
        throw new Error('تعذر تحميل إجماليات مشتريات العملاء')
      }

      const page = (data ?? []) as SaleSummaryRow[]
      sales.push(...page)

      if (page.length < PAGE_SIZE) {
        break
      }

      offset += PAGE_SIZE
    }
  }

  return sales
}

/**
 * تحميل جميع المرتجعات على دفعات من أرقام الفواتير.
 */
async function loadAllReturns(
  admin: ReturnType<typeof createAdminClient>,
  storeId: string,
  saleIds: string[]
): Promise<ReturnSummaryRow[]> {
  const returns: ReturnSummaryRow[] = []

  for (
    let batchStart = 0;
    batchStart < saleIds.length;
    batchStart += ID_BATCH_SIZE
  ) {
    const saleIdBatch = saleIds.slice(
      batchStart,
      batchStart + ID_BATCH_SIZE
    )

    let offset = 0

    while (true) {
      const { data, error } = await admin
        .from('dokkan_sale_returns')
        .select(`
          sale_id,
          return_type,
          refund_amount,
          exchange_difference,
          exchange_difference_direction
        `)
        .eq('store_id', storeId)
        .in('sale_id', saleIdBatch)
        .order('id', { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1)

      if (error) {
        console.error(
          '[Customers Summary] Failed to load returns:',
          error
        )
        throw new Error('تعذر تحميل مرتجعات العملاء')
      }

      const page = (data ?? []) as ReturnSummaryRow[]
      returns.push(...page)

      if (page.length < PAGE_SIZE) {
        break
      }

      offset += PAGE_SIZE
    }
  }

  return returns
}

/**
 * يرجع قائمة العملاء مع:
 * - عدد الفواتير ضمن نطاق الفروع المسموح بها.
 * - صافي المشتريات بعد خصم المبالغ المستردة فعليًا.
 *
 * لا يغيّر total_spent أو أي بيانات محفوظة في قاعدة البيانات.
 * net_purchase_total قيمة محسوبة للعرض فقط.
 */
export async function listCustomersWithNetPurchases(
  storeId: string
): Promise<CustomerSummaryRow[]> {
  if (!storeId) {
    throw new Error('STORE_ID_REQUIRED')
  }

  const context = await requireRedaContext()

  if (context.storeId !== storeId) {
    throw new Error('STORE_ACCESS_DENIED')
  }

  const { data: customerData, error: customersError } =
    await context.supabase.rpc('dokkan_list_customers', {
      p_store_id: storeId,
      p_search: null,
    })

  if (customersError) {
    console.error(
      '[Customers Summary] Failed to load customers:',
      customersError
    )
    throw new Error('تعذر تحميل قائمة العملاء')
  }

  const customers = (customerData ?? []) as CustomerSummaryRow[]

  if (customers.length === 0) {
    return []
  }

  const customerIds = customers
    .map((customer) => customer.id)
    .filter(Boolean)

  if (customerIds.length === 0) {
    return customers.map((customer) => ({
      ...customer,
      total_orders: 0,
      net_purchase_total: 0,
    }))
  }

  // تحديد الفروع التي يحق للمستخدم الاطلاع على فواتيرها.
  let allowedBranchIds: string[] | null = null

  if (
    context.membership.role !== 'owner' &&
    context.membership.role !== 'admin'
  ) {
    const { data: assignments, error: assignmentsError } =
      await context.supabase
        .from('dokkan_member_branches')
        .select('branch_id')
        .eq('store_id', storeId)
        .eq('member_id', context.membership.id)

    if (assignmentsError) {
      console.error(
        '[Customers Summary] Failed to load branch assignments:',
        assignmentsError
      )
      throw new Error('تعذر التحقق من صلاحيات الفروع')
    }

    allowedBranchIds = Array.from(
      new Set((assignments ?? []).map((item) => item.branch_id))
    )

    if (allowedBranchIds.length === 0) {
      return customers.map((customer) => ({
        ...customer,
        total_orders: 0,
        net_purchase_total: 0,
      }))
    }
  }

  const admin = createAdminClient()

  // هذه الفواتير هي المصدر الموحد لعدد الفواتير وإجمالي المشتريات.
  const sales = await loadAllSales(
    admin,
    storeId,
    customerIds,
    allowedBranchIds
  )

  if (sales.length === 0) {
    return customers.map((customer) => ({
      ...customer,
      total_orders: 0,
      net_purchase_total: 0,
    }))
  }

  const saleIds = sales.map((sale) => sale.id)
  const returns = await loadAllReturns(admin, storeId, saleIds)

  const grossByCustomer = new Map<string, number>()
  const orderCountByCustomer = new Map<string, number>()
  const customerBySaleId = new Map<string, string>()
  const refundsByCustomer = new Map<string, number>()

  for (const sale of sales) {
    const customerId = sale.customer_id

    if (!customerId) continue

    customerBySaleId.set(sale.id, customerId)

    grossByCustomer.set(
      customerId,
      (grossByCustomer.get(customerId) ?? 0) +
        Number(sale.total ?? 0)
    )

    orderCountByCustomer.set(
      customerId,
      (orderCountByCustomer.get(customerId) ?? 0) + 1
    )
  }

  for (const record of returns) {
    const customerId = customerBySaleId.get(record.sale_id)

    if (!customerId) continue

    const refundAmount = getActualRefundAmount(record)

    if (refundAmount <= 0) continue

    refundsByCustomer.set(
      customerId,
      (refundsByCustomer.get(customerId) ?? 0) + refundAmount
    )
  }

  return customers.map((customer) => {
    const grossTotal = grossByCustomer.get(customer.id) ?? 0
    const refundedTotal = refundsByCustomer.get(customer.id) ?? 0
    const orderCount = orderCountByCustomer.get(customer.id) ?? 0

    return {
      ...customer,
      total_orders: orderCount,
      net_purchase_total: Math.max(
        0,
        grossTotal - refundedTotal
      ),
    }
  })
}