
'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import {
  getSupplierStatement,
  type SupplierStatement,
} from '@/app/actions/supplier-statement'

function money(value: number | null | undefined) {
  return `${Number(value ?? 0).toLocaleString('ar-EG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ج.م`
}

function date(value: string | null | undefined) {
  if (!value) return '—'

  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return '—'

  return parsed.toLocaleString('ar-EG')
}

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    pending: 'معلق',
    paid: 'مدفوع',
    partially_received: 'استلام جزئي',
    received: 'تم الاستلام',
    cancelled: 'ملغي',
  }

  return labels[status] ?? status
}

function SummaryCard({
  title,
  value,
  description,
}: {
  title: string
  value: number
  description?: string
}) {
  return (
    <div className="rounded-xl border border-[#e2e8f0] bg-white p-4">
      <p className="text-sm font-semibold text-[#64748b]">{title}</p>
      <p className="mt-2 text-xl font-extrabold text-[#172554]">
        {money(value)}
      </p>
      {description && (
        <p className="mt-1 text-xs text-[#94a3b8]">{description}</p>
      )}
    </div>
  )
}

export default function SupplierStatementPage({
  supplierId,
}: {
  supplierId: string
}) {
  const [statement, setStatement] = useState<SupplierStatement | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true

    async function load() {
      setLoading(true)
      setError('')

      try {
        const result = await getSupplierStatement(supplierId)

        if (active) {
          setStatement(result)
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'تعذر تحميل كشف حساب المورد'
          )
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void load()

    return () => {
      active = false
    }
  }, [supplierId])

  if (loading) {
    return (
      <section className="rounded-2xl border border-[#e2e8f0] bg-white p-8 text-center">
        <p className="font-semibold text-[#64748b]">
          جارٍ تحميل كشف حساب المورد...
        </p>
      </section>
    )
  }

  if (error || !statement) {
    return (
      <section className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
        <p role="alert" className="font-bold text-red-700">
          {error || 'لم يتم العثور على بيانات المورد'}
        </p>

        <Link
          href="/suppliers"
          className="mt-4 inline-flex rounded-xl border border-[#dfe5e7] px-4 py-2 font-semibold"
        >
          العودة إلى الموردين
        </Link>
      </section>
    )
  }

  const { supplier, summary } = statement
  const invoices = Array.isArray(statement.invoices)
    ? statement.invoices
    : []

  return (
    <div className="grid gap-5">
      <section className="rounded-2xl border border-[#e2e8f0] bg-white p-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-sm font-semibold text-[#64748b]">
              كشف حساب المورد
            </p>

            <h2 className="mt-1 text-2xl font-extrabold text-[#172554]">
              {supplier.name}
            </h2>

            <p className="mt-2 text-sm text-[#64748b]">
              {supplier.phone || 'بدون هاتف'}
              {supplier.address ? ` · ${supplier.address}` : ''}
            </p>
          </div>

          <Link
            href="/suppliers"
            className="inline-flex w-fit rounded-xl border border-[#dfe5e7] px-4 py-2.5 text-sm font-bold"
          >
            العودة إلى الموردين
          </Link>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          title="إجمالي الفواتير المستلمة"
          value={summary.received_invoice_total}
        />

        <SummaryCard
          title="إجمالي المدفوعات"
          value={summary.total_paid}
        />

        <SummaryCard
          title="الدفعات المقدمة"
          value={summary.advance_paid}
          description="مدفوعات مرتبطة بفواتير لم يتم استلامها بالكامل"
        />

        <SummaryCard
          title="الرصيد المستحق"
          value={summary.balance}
          description="الفواتير المستلمة ناقص إجمالي المدفوعات"
        />
      </section>

      <section className="rounded-2xl border border-[#e2e8f0] bg-white p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="text-lg font-extrabold">الفواتير والمشتريات</h3>

          <p className="text-sm text-[#64748b]">
            إجمالي فواتير لم يتم استلامها:{' '}
            <strong className="text-[#172554]">
              {money(summary.unreceived_invoice_total)}
            </strong>
          </p>
        </div>

        {!invoices.length ? (
          <p className="py-10 text-center text-sm text-[#94a3b8]">
            لا توجد فواتير مسجلة لهذا المورد في الفروع المتاحة لك.
          </p>
        ) : (
          <div className="mt-5 grid gap-4">
            {invoices.map((invoice) => {
              const payments = Array.isArray(invoice.payments)
                ? invoice.payments
                : []

              return (
                <article
                  key={invoice.id}
                  className="rounded-xl border border-[#edf0f2] p-4"
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div>
                      <p className="font-extrabold text-[#172554]">
                        فاتورة شراء
                      </p>

                      <p className="mt-1 text-xs text-[#94a3b8]">
                        {invoice.id}
                      </p>

                      <p className="mt-2 text-sm text-[#64748b]">
                        الفرع: {invoice.branch?.name || '—'}
                      </p>

                      <p className="mt-1 text-sm text-[#64748b]">
                        التاريخ: {date(invoice.created_at)}
                      </p>

                      {invoice.posted_at && (
                        <p className="mt-1 text-sm text-[#64748b]">
                          تاريخ الاستلام: {date(invoice.posted_at)}
                        </p>
                      )}
                    </div>

                    <span className="w-fit rounded-full bg-[#eaf7f5] px-3 py-1.5 text-xs font-bold text-[#087f70]">
                      {statusLabel(invoice.status)}
                    </span>
                  </div>

                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <div>
                      <p className="text-xs text-[#94a3b8]">قيمة الفاتورة</p>
                      <p className="mt-1 font-bold">
                        {money(invoice.total)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-[#94a3b8]">المدفوع</p>
                      <p className="mt-1 font-bold text-[#087f70]">
                        {money(invoice.amount_paid)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-[#94a3b8]">المتبقي</p>
                      <p className="mt-1 font-bold text-[#b45309]">
                        {money(invoice.remaining)}
                      </p>
                    </div>
                  </div>

                  {invoice.notes && (
                    <p className="mt-3 text-sm text-[#64748b]">
                      ملاحظات: {invoice.notes}
                    </p>
                  )}

                  <div className="mt-4 border-t border-[#edf0f2] pt-4">
                    <h4 className="font-bold">المدفوعات المسجلة</h4>

                    {!payments.length ? (
                      <p className="mt-2 text-sm text-[#94a3b8]">
                        لا توجد مدفوعات مسجلة على هذه الفاتورة.
                      </p>
                    ) : (
                      <div className="mt-3 overflow-x-auto">
                        <table className="w-full min-w-[500px] text-right text-sm">
                          <thead>
                            <tr className="border-b text-[#94a3b8]">
                              <th className="p-2">التاريخ</th>
                              <th className="p-2">المبلغ</th>
                              <th className="p-2">طريقة الدفع</th>
                              <th className="p-2">ملاحظات</th>
                            </tr>
                          </thead>

                          <tbody>
                            {payments.map((payment) => (
                              <tr
                                key={payment.id}
                                className="border-b last:border-0"
                              >
                                <td className="p-2">
                                  {date(payment.created_at)}
                                </td>

                                <td className="p-2 font-bold">
                                  {money(payment.amount)}
                                </td>

                                <td className="p-2">
                                  {payment.payment_method || '—'}
                                </td>

                                <td className="p-2">
                                  {payment.notes || '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
