
'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  getSupplierStatement,
  type SupplierStatement,
} from '@/app/actions/supplier-statement'
import { recordSupplierPayment } from '@/app/actions/purchases'

type PaymentAttempt = {
  key: string
  amount: number
  paymentMethod: string
  notes: string
}

const PAYMENT_STORAGE_KEY = (storeId: string) =>
  `dokkan:supplier-statement-payments:${storeId}`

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

function paymentMethodLabel(method: string) {
  const labels: Record<string, string> = {
    cash: 'نقدي',
    card: 'بطاقة',
    transfer: 'تحويل بنكي',
  }

  return labels[method] ?? method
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
      <p className="text-sm font-semibold text-[#64748b]">
        {title}
      </p>

      <p className="mt-2 text-xl font-extrabold text-[#172554]">
        {money(value)}
      </p>

      {description && (
        <p className="mt-1 text-xs text-[#94a3b8]">
          {description}
        </p>
      )}
    </div>
  )
}

function isValidAttempts(
  value: unknown
): value is Record<string, PaymentAttempt> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    return false
  }

  return Object.entries(value).every(
    ([purchaseId, attempt]) => {
      if (
        !purchaseId ||
        !attempt ||
        typeof attempt !== 'object'
      ) {
        return false
      }

      const item = attempt as Partial<PaymentAttempt>

      return (
        typeof item.key === 'string' &&
        item.key.length >= 8 &&
        typeof item.amount === 'number' &&
        Number.isFinite(item.amount) &&
        item.amount > 0 &&
        typeof item.paymentMethod === 'string' &&
        ['cash', 'card', 'transfer'].includes(
          item.paymentMethod
        ) &&
        typeof item.notes === 'string'
      )
    }
  )
}

export default function SupplierStatementPage({
  supplierId,
  storeId,
}: {
  supplierId: string
  storeId: string
}) {
  const router = useRouter()

  const [statement, setStatement] =
    useState<SupplierStatement | null>(null)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busyPurchaseId, setBusyPurchaseId] = useState('')

  const [paymentAmounts, setPaymentAmounts] =
    useState<Record<string, string>>({})

  const [paymentMethods, setPaymentMethods] =
    useState<Record<string, string>>({})

  const [paymentNotes, setPaymentNotes] =
    useState<Record<string, string>>({})

  const [paymentAttempts, setPaymentAttempts] =
    useState<Record<string, PaymentAttempt>>({})

  async function loadStatement() {
    setLoading(true)
    setError('')

    try {
      const result = await getSupplierStatement(supplierId)
      setStatement(result)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر تحميل كشف حساب المورد'
      )
    } finally {
      setLoading(false)
    }
  }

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

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(
        PAYMENT_STORAGE_KEY(storeId)
      )

      if (!saved) return

      const parsed: unknown = JSON.parse(saved)

      if (isValidAttempts(parsed)) {
        setPaymentAttempts(parsed)

        if (Object.keys(parsed).length > 0) {
          setMessage(
            'تم استعادة محاولة دفع غير مؤكدة. أعد المحاولة بنفس المبلغ وطريقة الدفع.'
          )
        }
      } else {
        sessionStorage.removeItem(
          PAYMENT_STORAGE_KEY(storeId)
        )
      }
    } catch {
      try {
        sessionStorage.removeItem(
          PAYMENT_STORAGE_KEY(storeId)
        )
      } catch {
        // تجاهل تعذر الوصول إلى تخزين المتصفح.
      }
    }
  }, [storeId])

  const saveAttempts = (
    attempts: Record<string, PaymentAttempt>
  ) => {
    try {
      if (Object.keys(attempts).length > 0) {
        sessionStorage.setItem(
          PAYMENT_STORAGE_KEY(storeId),
          JSON.stringify(attempts)
        )
      } else {
        sessionStorage.removeItem(
          PAYMENT_STORAGE_KEY(storeId)
        )
      }

      return true
    } catch {
      return false
    }
  }

  const payInvoice = async (
    invoice: SupplierStatement['invoices'][number]
  ) => {
    if (busyPurchaseId) return

    if (invoice.status === 'cancelled') {
      setMessage('لا يمكن تسجيل دفعة على فاتورة ملغاة.')
      return
    }

    const existingAttempt = paymentAttempts[invoice.id]

    const amount = existingAttempt
      ? existingAttempt.amount
      : Number(paymentAmounts[invoice.id])

    const paymentMethod =
      existingAttempt?.paymentMethod ||
      paymentMethods[invoice.id] ||
      'cash'

    const notes =
      existingAttempt?.notes ??
      paymentNotes[invoice.id] ??
      ''

    const remaining = Math.max(
      0,
      Number(invoice.total || 0) -
        Number(invoice.amount_paid || 0)
    )

    if (
      !Number.isFinite(amount) ||
      amount <= 0 ||
      (!existingAttempt && amount > remaining)
    ) {
      setMessage(
        'تحقق من مبلغ الدفعة، ويجب ألا يتجاوز المتبقي من الفاتورة.'
      )
      return
    }

    const attempt: PaymentAttempt =
      existingAttempt ?? {
        key: crypto.randomUUID(),
        amount,
        paymentMethod,
        notes,
      }

    const nextAttempts = {
      ...paymentAttempts,
      [invoice.id]: attempt,
    }

    if (!saveAttempts(nextAttempts)) {
      setMessage(
        'تعذر حفظ محاولة الدفع في المتصفح. لم يتم إرسال الدفعة.'
      )
      return
    }

    setPaymentAttempts(nextAttempts)
    setBusyPurchaseId(invoice.id)
    setMessage('')

    try {
      const result = await recordSupplierPayment(
        storeId,
        invoice.id,
        attempt.amount,
        attempt.paymentMethod,
        attempt.notes,
        attempt.key
      )

      if (!result.ok) {
        setMessage(
          `${result.message} رقم المتابعة: ${result.diagnosticId}. يمكنك إعادة المحاولة بنفس البيانات.`
        )
        return
      }

      const remainingAttempts = {
        ...nextAttempts,
      }

      delete remainingAttempts[invoice.id]

      if (!saveAttempts(remainingAttempts)) {
        setMessage(
          'تم تسجيل الدفعة بنجاح، لكن تعذر تحديث بيانات المحاولة المحفوظة. لا تنشئ دفعة جديدة.'
        )
      }

      setPaymentAttempts(remainingAttempts)

      setPaymentAmounts((current) => ({
        ...current,
        [invoice.id]: '',
      }))

      setPaymentNotes((current) => ({
        ...current,
        [invoice.id]: '',
      }))

      setMessage(result.message)

      await loadStatement()
      router.refresh()
    } catch {
      setMessage(
        'لم نتمكن من تأكيد نتيجة الدفع. أعد المحاولة بنفس المبلغ وطريقة الدفع دون إنشاء محاولة جديدة.'
      )
    } finally {
      setBusyPurchaseId('')
    }
  }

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

      {message && (
        <div
          role="status"
          className="rounded-xl border border-[#dcebe8] bg-[#f0faf8] p-4 text-sm font-semibold text-[#087f70]"
        >
          {message}
        </div>
      )}

      <section className="rounded-2xl border border-[#e2e8f0] bg-white p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="text-lg font-extrabold">
            الفواتير والمشتريات
          </h3>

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

              const remaining = Math.max(
                0,
                Number(invoice.total || 0) -
                  Number(invoice.amount_paid || 0)
              )

              const attempt = paymentAttempts[invoice.id]
              const isBusy = busyPurchaseId === invoice.id
              const canPay =
                remaining > 0 &&
                invoice.status !== 'cancelled'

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
                      <p className="text-xs text-[#94a3b8]">
                        قيمة الفاتورة
                      </p>
                      <p className="mt-1 font-bold">
                        {money(invoice.total)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-[#94a3b8]">
                        المدفوع
                      </p>
                      <p className="mt-1 font-bold text-[#087f70]">
                        {money(invoice.amount_paid)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-[#94a3b8]">
                        المتبقي
                      </p>
                      <p className="mt-1 font-bold text-[#b45309]">
                        {money(remaining)}
                      </p>
                    </div>
                  </div>

                  {invoice.notes && (
                    <p className="mt-3 text-sm text-[#64748b]">
                      ملاحظات الفاتورة: {invoice.notes}
                    </p>
                  )}

                  {canPay && (
                    <div className="mt-5 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-4">
                      <h4 className="font-extrabold text-[#172554]">
                        تسجيل دفعة للمورد
                      </h4>

                      {invoice.status !== 'received' && (
                        <p className="mt-1 text-xs text-[#64748b]">
                          يمكن تسجيل دفعة مقدمة قبل اكتمال استلام الفاتورة.
                        </p>
                      )}

                      {attempt && (
                        <p className="mt-2 text-xs font-semibold text-[#b45309]">
                          توجد محاولة دفع غير مؤكدة. أعد إرسال نفس البيانات لتجنب تكرار الدفعة.
                        </p>
                      )}

                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <label className="grid gap-1 text-sm font-semibold text-[#475569]">
                          مبلغ الدفعة
                          <input
                            type="number"
                            min="0.01"
                            max={remaining}
                            step="0.01"
                            value={
                              attempt
                                ? String(attempt.amount)
                                : paymentAmounts[invoice.id] ?? ''
                            }
                            disabled={Boolean(attempt) || isBusy}
                            onChange={(event) =>
                              setPaymentAmounts((current) => ({
                                ...current,
                                [invoice.id]: event.target.value,
                              }))
                            }
                            placeholder="أدخل مبلغ الدفعة"
                            className="min-w-0 rounded-xl border border-[#dce3e8] bg-white px-3 py-2.5 text-[#172554] outline-none focus:border-[#0d9488] disabled:opacity-70"
                          />
                        </label>

                        <label className="grid gap-1 text-sm font-semibold text-[#475569]">
                          طريقة الدفع
                          <select
                            value={
                              attempt?.paymentMethod ||
                              paymentMethods[invoice.id] ||
                              'cash'
                            }
                            disabled={Boolean(attempt) || isBusy}
                            onChange={(event) =>
                              setPaymentMethods((current) => ({
                                ...current,
                                [invoice.id]: event.target.value,
                              }))
                            }
                            className="min-w-0 rounded-xl border border-[#dce3e8] bg-white px-3 py-2.5 text-[#172554] outline-none focus:border-[#0d9488] disabled:opacity-70"
                          >
                            <option value="cash">نقدي</option>
                            <option value="card">بطاقة</option>
                            <option value="transfer">تحويل بنكي</option>
                          </select>
                        </label>

                        <label className="grid gap-1 text-sm font-semibold text-[#475569] sm:col-span-2">
                          ملاحظات الدفعة
                          <input
                            type="text"
                            value={
                              attempt?.notes ??
                              paymentNotes[invoice.id] ??
                              ''
                            }
                            disabled={Boolean(attempt) || isBusy}
                            onChange={(event) =>
                              setPaymentNotes((current) => ({
                                ...current,
                                [invoice.id]: event.target.value,
                              }))
                            }
                            placeholder="ملاحظات اختيارية"
                            className="min-w-0 rounded-xl border border-[#dce3e8] bg-white px-3 py-2.5 text-[#172554] outline-none focus:border-[#0d9488] disabled:opacity-70"
                          />
                        </label>
                      </div>

                      <button
                        type="button"
                        disabled={Boolean(busyPurchaseId)}
                        onClick={() => void payInvoice(invoice)}
                        className="mt-3 w-full rounded-xl bg-[#0d9488] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#0f766e] disabled:cursor-not-allowed disabled:opacity-50 sm:w-fit"
                      >
                        {isBusy
                          ? 'جارٍ تسجيل الدفعة...'
                          : attempt
                            ? 'إعادة المحاولة بنفس الدفعة'
                            : 'تسجيل الدفعة'}
                      </button>
                    </div>
                  )}

                  <div className="mt-4 border-t border-[#edf0f2] pt-4">
                    <h4 className="font-bold">
                      المدفوعات المسجلة
                    </h4>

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
                                  {paymentMethodLabel(
                                    payment.payment_method
                                  )}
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
