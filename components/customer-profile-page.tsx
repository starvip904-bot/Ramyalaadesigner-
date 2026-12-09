
'use client'

import Link from 'next/link'

type Customer = {
  id: string
  name: string
  phone?: string | null
  email?: string | null
  address?: string | null
  notes?: string | null
  total_orders?: number | null
  total_spent?: number | string | null
  status?: string | null
  created_at?: string | null
}

type SaleItem = {
  id: string
  quantity: number | string
  unit_price: number | string
  discount?: number | string | null
  dokkan_product_variants?: {
    sku?: string | null
    size?: string | null
    color?: string | null
    dokkan_products?: {
      name?: string | null
    } | null
  } | null
}

type Sale = {
  id: string
  branch_id: string
  subtotal?: number | string | null
  discount?: number | string | null
  tax_amount?: number | string | null
  total?: number | string | null
  amount_paid?: number | string | null
  remaining?: number | string | null
  payment_method?: string | null
  status?: string | null
  notes?: string | null
  created_at: string
  dokkan_branches?: {
    name?: string | null
  } | null
  dokkan_sale_items: SaleItem[]
}

type ReturnItem = {
  quantity: number | string
  amount?: number | string | null
  item_condition?: string | null
  dokkan_product_variants?: {
    sku?: string | null
    size?: string | null
    color?: string | null
    dokkan_products?: {
      name?: string | null
    } | null
  } | null
}

type ExchangeItem = {
  id: string
  quantity: number | string
  unit_price?: number | string | null
  amount?: number | string | null
  dokkan_product_variants?: {
    sku?: string | null
    size?: string | null
    color?: string | null
    dokkan_products?: {
      name?: string | null
    } | null
  } | null
}

type CustomerReturn = {
  id: string
  sale_id: string
  return_type?: string | null
  refund_amount?: number | string | null
  refund_method?: string | null
  exchange_difference?: number | string | null
  exchange_payment_method?: string | null
  exchange_difference_direction?: string | null
  notes?: string | null
  created_at: string
  dokkan_sale_return_items: ReturnItem[]
  dokkan_sale_return_exchange_items: ExchangeItem[]
}

type CustomerProfileData = {
  customer: Customer
  sales: Sale[]
  returns: CustomerReturn[]
  summary: {
    invoiceCount: number
    purchaseTotal: number
    returnCount: number
    refundedTotal: number
  }
}

function money(value: number | string | null | undefined) {
  return `${Number(value ?? 0).toLocaleString('ar-EG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ج.م`
}

function number(value: number | string | null | undefined) {
  return Number(value ?? 0).toLocaleString('ar-EG')
}

function date(value: string | null | undefined) {
  if (!value) return '—'

  const parsed = new Date(value)

  if (Number.isNaN(parsed.getTime())) return '—'

  return parsed.toLocaleString('ar-EG', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

function paymentMethod(value?: string | null) {
  const methods: Record<string, string> = {
    cash: 'نقدي',
    card: 'بطاقة',
    transfer: 'تحويل',
    wallet: 'محفظة',
  }

  return value ? methods[value] ?? value : 'غير محدد'
}

function saleStatus(value?: string | null) {
  const statuses: Record<string, string> = {
    completed: 'مكتملة',
    paid: 'مدفوعة',
    cancelled: 'ملغاة',
    refunded: 'مستردة',
    partially_returned: 'مرتجع جزئي',
    returned: 'مرتجعة',
  }

  return value ? statuses[value] ?? value : 'غير محدد'
}

function returnType(value?: string | null) {
  const types: Record<string, string> = {
    return: 'استرجاع',
    refund: 'استرداد',
    exchange: 'استبدال',
  }

  return value ? types[value] ?? value : 'مرتجع'
}

function productName(item: {
  dokkan_product_variants?: {
    sku?: string | null
    size?: string | null
    color?: string | null
    dokkan_products?: {
      name?: string | null
    } | null
  } | null
}) {
  const variant = item.dokkan_product_variants

  const parts = [
    variant?.dokkan_products?.name,
    variant?.size,
    variant?.color,
  ].filter(Boolean)

  return parts.join(' - ') || variant?.sku || 'منتج'
}

function exchangeSettlement(record: CustomerReturn) {
  if (record.return_type !== 'exchange') {
    return null
  }

  const difference = Math.abs(
    Number(record.exchange_difference ?? 0)
  )

  if (
    record.exchange_difference_direction === 'customer_refund'
  ) {
    return {
      title: 'المتجر رد للعميل',
      amount: difference,
      method: paymentMethod(record.exchange_payment_method),
      color: 'text-[#0f766e]',
    }
  }

  if (
    record.exchange_difference_direction === 'customer_pays'
  ) {
    return {
      title: 'العميل دفع للمتجر',
      amount: difference,
      method: paymentMethod(record.exchange_payment_method),
      color: 'text-[#a66b22]',
    }
  }

  return {
    title: 'استبدال بدون فرق',
    amount: 0,
    method: 'غير مطلوب',
    color: 'text-[#526575]',
  }
}

function SummaryCard({
  title,
  value,
  description,
}: {
  title: string
  value: string
  description: string
}) {
  return (
    <div className="rounded-2xl border border-[#e2eeeb] bg-white p-4 shadow-sm">
      <p className="text-sm font-bold text-[#71858d]">{title}</p>
      <p className="mt-3 break-words text-xl font-extrabold text-[#17364b]">
        {value}
      </p>
      <p className="mt-1 text-xs text-[#91a0a8]">{description}</p>
    </div>
  )
}

export default function CustomerProfilePage({
  data,
}: {
  data: CustomerProfileData
}) {
  const { customer, sales, returns, summary } = data

  return (
    <main dir="rtl" className="space-y-6">
      <section className="overflow-hidden rounded-3xl border border-[#dcefeb] bg-white shadow-sm">
        <div className="bg-gradient-to-l from-[#123b52] to-[#0f766e] p-5 text-white md:p-7">
          <Link
            href="/customers"
            className="inline-flex items-center gap-2 rounded-lg bg-white/10 px-3 py-2 text-sm font-bold text-white transition hover:bg-white/20"
          >
            <span>→</span>
            العودة إلى العملاء
          </Link>

          <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-3xl font-extrabold">
              {customer.name.trim().charAt(0) || 'ع'}
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="break-words text-2xl font-extrabold md:text-3xl">
                  {customer.name}
                </h1>

                <span
                  className={`rounded-full px-3 py-1 text-xs font-bold ${
                    customer.status === 'inactive'
                      ? 'bg-white/15 text-white'
                      : 'bg-[#c8f5e8] text-[#115e59]'
                  }`}
                >
                  {customer.status === 'inactive' ? 'مؤرشف' : 'نشط'}
                </span>
              </div>

              <p className="mt-2 text-sm text-[#d5f2ec]">
                ملف العميل وسجل تعاملاته مع المتجر
              </p>
            </div>
          </div>
        </div>

        <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <p className="text-xs font-bold text-[#8a9ba2]">رقم الهاتف</p>
            <p className="mt-2 font-bold text-[#17364b]" dir="auto">
              {customer.phone || 'غير مسجل'}
            </p>
          </div>

          <div>
            <p className="text-xs font-bold text-[#8a9ba2]">
              البريد الإلكتروني
            </p>
            <p className="mt-2 break-all font-bold text-[#17364b]">
              {customer.email || 'غير مسجل'}
            </p>
          </div>

          <div>
            <p className="text-xs font-bold text-[#8a9ba2]">العنوان</p>
            <p className="mt-2 break-words font-bold text-[#17364b]">
              {customer.address || 'غير مسجل'}
            </p>
          </div>

          <div>
            <p className="text-xs font-bold text-[#8a9ba2]">
              تاريخ تسجيل العميل
            </p>
            <p className="mt-2 font-bold text-[#17364b]">
              {date(customer.created_at)}
            </p>
          </div>

          {customer.notes && (
            <div className="sm:col-span-2">
              <p className="text-xs font-bold text-[#8a9ba2]">
                ملاحظات
              </p>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-[#526575]">
                {customer.notes}
              </p>
            </div>
          )}
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          title="عدد الفواتير"
          value={number(summary.invoiceCount)}
          description="جميع الفواتير المسجلة للعميل"
        />

        <SummaryCard
          title="صافي المشتريات"
          value={money(summary.purchaseTotal)}
          description="بعد خصم المبالغ المستردة فعليًا"
        />

        <SummaryCard
          title="عدد المرتجعات"
          value={number(summary.returnCount)}
          description="عمليات الاسترجاع والاستبدال"
        />

        <SummaryCard
          title="إجمالي المبالغ المستردة"
          value={money(summary.refundedTotal)}
          description="يشمل الاسترداد النقدي وفرق الاستبدال المردود"
        />
      </section>

      <section className="rounded-2xl border border-[#e2e8f0] bg-white p-4 shadow-sm md:p-5">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-[#17364b]">
              سجل فواتير العميل
            </h2>
            <p className="mt-1 text-sm text-[#82919d]">
              الفواتير المسجلة في فروع المتجر المسموح بعرضها
            </p>
          </div>

          <span className="rounded-full bg-[#e9f7f4] px-3 py-1.5 text-xs font-bold text-[#0f766e]">
            {number(sales.length)} فاتورة
          </span>
        </div>

        {sales.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#d5e3e3] p-8 text-center text-sm text-[#82919d]">
            لا توجد فواتير مسجلة لهذا العميل حتى الآن.
          </div>
        ) : (
          <div className="space-y-4">
            {sales.map((sale) => (
              <article
                key={sale.id}
                className="overflow-hidden rounded-2xl border border-[#e6eeee]"
              >
                <div className="flex flex-col gap-3 bg-[#f7fbfa] p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-extrabold text-[#17364b]">
                      فاتورة #{sale.id.slice(0, 8)}
                    </p>
                    <p className="mt-1 text-xs text-[#81939c]">
                      {date(sale.created_at)}
                    </p>
                    <p className="mt-1 text-xs text-[#81939c]">
                      الفرع: {sale.dokkan_branches?.name || 'غير محدد'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-[#e6f5f1] px-3 py-1.5 text-xs font-bold text-[#0f766e]">
                      {saleStatus(sale.status)}
                    </span>
                    <span className="rounded-full bg-white px-3 py-1.5 text-xs font-bold text-[#526575]">
                      {paymentMethod(sale.payment_method)}
                    </span>
                  </div>
                </div>

                <div className="space-y-3 p-4">
                  {sale.dokkan_sale_items?.length ? (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[420px] text-right text-sm">
                        <thead>
                          <tr className="border-b border-[#e8eeee] text-xs text-[#81939c]">
                            <th className="px-2 py-3">المنتج</th>
                            <th className="px-2 py-3">الكمية</th>
                            <th className="px-2 py-3">سعر الوحدة</th>
                            <th className="px-2 py-3">الخصم</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sale.dokkan_sale_items.map((item) => (
                            <tr
                              key={item.id}
                              className="border-b border-[#f0f3f3] last:border-0"
                            >
                              <td className="px-2 py-3 font-bold text-[#425966]">
                                {productName(item)}
                              </td>
                              <td className="px-2 py-3 text-[#526575]">
                                {number(item.quantity)}
                              </td>
                              <td className="px-2 py-3 text-[#526575]">
                                {money(item.unit_price)}
                              </td>
                              <td className="px-2 py-3 text-[#526575]">
                                {money(item.discount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-sm text-[#91a0a8]">
                      لا توجد تفاصيل أصناف متاحة لهذه الفاتورة.
                    </p>
                  )}

                  <div className="grid grid-cols-2 gap-3 rounded-xl bg-[#f8fbfa] p-3 sm:grid-cols-4">
                    <div>
                      <p className="text-xs text-[#81939c]">الإجمالي</p>
                      <p className="mt-1 font-extrabold text-[#17364b]">
                        {money(sale.total)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-[#81939c]">المدفوع</p>
                      <p className="mt-1 font-extrabold text-[#0f766e]">
                        {money(sale.amount_paid)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-[#81939c]">الخصم</p>
                      <p className="mt-1 font-bold text-[#526575]">
                        {money(sale.discount)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-[#81939c]">الضريبة</p>
                      <p className="mt-1 font-bold text-[#526575]">
                        {money(sale.tax_amount)}
                      </p>
                    </div>
                  </div>

                  {sale.notes && (
                    <p className="text-xs leading-6 text-[#81939c]">
                      ملاحظات الفاتورة: {sale.notes}
                    </p>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-[#e2e8f0] bg-white p-4 shadow-sm md:p-5">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-[#17364b]">
              سجل المرتجعات والاستبدال
            </h2>
            <p className="mt-1 text-sm text-[#82919d]">
              تفاصيل الاسترجاع والمبالغ وفرق الاستبدال
            </p>
          </div>

          <span className="rounded-full bg-[#fff5e9] px-3 py-1.5 text-xs font-bold text-[#a66b22]">
            {number(returns.length)} عملية
          </span>
        </div>

        {returns.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#d5e3e3] p-8 text-center text-sm text-[#82919d]">
            لا توجد مرتجعات أو عمليات استبدال مسجلة لهذا العميل.
          </div>
        ) : (
          <div className="space-y-3">
            {returns.map((record) => {
              const settlement = exchangeSettlement(record)

              return (
                <article
                  key={record.id}
                  className="rounded-2xl border border-[#eee8df] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-extrabold text-[#17364b]">
                        {returnType(record.return_type)}
                      </p>
                      <p className="mt-1 text-xs text-[#81939c]">
                        فاتورة #{record.sale_id.slice(0, 8)}
                      </p>
                      <p className="mt-1 text-xs text-[#81939c]">
                        {date(record.created_at)}
                      </p>
                    </div>

                    <div className="text-left">
                      <p className="text-xs text-[#81939c]">
                        {record.return_type === 'exchange'
                          ? 'استرداد نقدي مسجل'
                          : 'المبلغ المسترد فعليًا'}
                      </p>
                      <p className="mt-1 font-extrabold text-[#0f766e]">
                        {money(
                          record.return_type === 'exchange'
                            ? settlement?.title === 'المتجر رد للعميل'
                              ? settlement.amount
                              : 0
                            : record.refund_amount
                        )}
                      </p>
                    </div>
                  </div>

                  {record.dokkan_sale_return_items?.length > 0 && (
                    <div className="mt-4">
                      <p className="mb-2 text-xs font-bold text-[#71858d]">
                        الأصناف المرتجعة
                      </p>
                      <div className="space-y-2">
                        {record.dokkan_sale_return_items.map((item, index) => (
                          <div
                            key={`${record.id}-return-${index}`}
                            className="flex flex-wrap justify-between gap-2 rounded-lg bg-[#fafafa] px-3 py-2 text-sm"
                          >
                            <span className="font-bold text-[#526575]">
                              {productName(item)}
                            </span>
                            <span className="text-[#81939c]">
                              الكمية: {number(item.quantity)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {record.dokkan_sale_return_exchange_items?.length > 0 && (
                    <div className="mt-4">
                      <p className="mb-2 text-xs font-bold text-[#71858d]">
                        أصناف الاستبدال
                      </p>
                      <div className="space-y-2">
                        {record.dokkan_sale_return_exchange_items.map((item) => (
                          <div
                            key={item.id}
                            className="flex flex-wrap justify-between gap-2 rounded-lg bg-[#f1f9f7] px-3 py-2 text-sm"
                          >
                            <span className="font-bold text-[#526575]">
                              {productName(item)}
                            </span>
                            <span className="text-[#81939c]">
                              الكمية: {number(item.quantity)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {settlement && (
                    <div className="mt-4 rounded-xl border border-[#e7eeee] bg-[#f8fbfa] p-3">
                      <p className="text-xs font-bold text-[#81939c]">
                        تسوية فرق الاستبدال
                      </p>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <p className={`font-extrabold ${settlement.color}`}>
                          {settlement.title}
                        </p>
                        <p className={`font-extrabold ${settlement.color}`}>
                          {money(settlement.amount)}
                        </p>
                      </div>

                      <p className="mt-2 text-xs text-[#81939c]">
                        طريقة التسوية: {settlement.method}
                      </p>
                    </div>
                  )}

                  {record.return_type !== 'exchange' && (
                    <div className="mt-4 rounded-xl bg-[#fbfbfa] p-3">
                      <p className="text-xs text-[#81939c]">
                        طريقة الاسترداد
                      </p>
                      <p className="mt-1 text-sm font-bold text-[#526575]">
                        {paymentMethod(record.refund_method)}
                      </p>
                    </div>
                  )}

                  {record.notes && (
                    <p className="mt-3 text-xs leading-6 text-[#81939c]">
                      ملاحظات: {record.notes}
                    </p>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </section>

      <div className="rounded-2xl border border-[#dcefeb] bg-[#f2faf7] p-4 text-sm leading-7 text-[#54716e]">
        صافي المشتريات يساوي إجمالي قيمة الفواتير بعد خصم المبالغ
        المستردة فعليًا، بما فيها فرق الاستبدال الذي تم رده للعميل.
        فرق الاستبدال الذي دفعه العميل للمتجر لا يُخصم من مشترياته
        المستردة. لا ينشئ هذا الملف مديونية على العميل ولا يسمح
        بدفعات لاحقة أو تقسيم قيمة الفاتورة؛ الدفع يتم كاملًا عند إتمام البيع.
      </div>
    </main>
  )
}
