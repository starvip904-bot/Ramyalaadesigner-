
'use client'

import { useMemo, useState } from 'react'
import {
  approveSubscriptionRequestAction,
  rejectSubscriptionRequestAction,
  type getPlatformSubscriptionRequestsAction,
} from '@/app/actions/subscription-requests'

type RequestStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'draft'
  | 'cancelled'
  | 'all'

type RequestRow = Awaited<
  ReturnType<typeof getPlatformSubscriptionRequestsAction>
>[number]

type StoreRelation = {
  name?: string | null
  phone?: string | null
} | null

const STATUS_LABELS: Record<string, string> = {
  pending: 'قيد المراجعة',
  approved: 'تمت الموافقة',
  rejected: 'مرفوض',
  draft: 'مسودة',
  cancelled: 'ملغي',
}

const PLAN_LABELS: Record<string, string> = {
  free: 'Free',
  basic: 'Basic',
  professional: 'Professional',
  enterprise: 'Enterprise',
}

const REQUEST_TYPE_LABELS: Record<string, string> = {
  subscription: 'اشتراك جديد',
  upgrade: 'ترقية خطة',
}

const FILTERS: {
  value: RequestStatus
  label: string
}[] = [
  { value: 'pending', label: 'قيد المراجعة' },
  { value: 'approved', label: 'تمت الموافقة' },
  { value: 'rejected', label: 'مرفوضة' },
  { value: 'draft', label: 'مسودات' },
  { value: 'cancelled', label: 'ملغاة' },
  { value: 'all', label: 'الكل' },
]

function formatDate(value: string | null | undefined) {
  if (!value) return 'غير محدد'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return 'غير محدد'
  }

  return date.toLocaleString('ar-EG', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Cairo',
  })
}

function formatAmount(value: number | string | null | undefined) {
  if (value === null || value === undefined) {
    return 'غير محدد'
  }

  const amount = Number(value)

  if (!Number.isFinite(amount)) {
    return 'غير محدد'
  }

  return `${amount.toLocaleString('ar-EG', {
    maximumFractionDigits: 2,
  })} جنيه`
}

function getStoreName(relation: unknown) {
  if (Array.isArray(relation)) {
    return (relation[0] as StoreRelation)?.name ?? 'متجر غير معروف'
  }

  if (relation && typeof relation === 'object') {
    return (relation as StoreRelation)?.name ?? 'متجر غير معروف'
  }

  return 'متجر غير معروف'
}

function getStorePhone(relation: unknown) {
  if (Array.isArray(relation)) {
    return (relation[0] as StoreRelation)?.phone ?? ''
  }

  if (relation && typeof relation === 'object') {
    return (relation as StoreRelation)?.phone ?? ''
  }

  return ''
}

function getDefaultEndDate() {
  const date = new Date()
  date.setMonth(date.getMonth() + 1)

  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

function getDateInputValue(value: string | null | undefined) {
  if (!value) return getDefaultEndDate()

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return getDefaultEndDate()
  }

  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

export default function SubscriptionRequestsManager({
  initialRequests,
  initialStatus = 'pending',
}: {
  initialRequests: RequestRow[]
  initialStatus?: RequestStatus
}) {
  const [requests, setRequests] = useState(initialRequests)
  const [statusFilter, setStatusFilter] =
    useState<RequestStatus>(initialStatus)

  const [selectedRequestId, setSelectedRequestId] =
    useState<string | null>(null)

  const [verifiedAmounts, setVerifiedAmounts] =
    useState<Record<string, string>>({})

  const [endDates, setEndDates] =
    useState<Record<string, string>>({})

  const [adminNotes, setAdminNotes] =
    useState<Record<string, string>>({})

  const [rejectionReasons, setRejectionReasons] =
    useState<Record<string, string>>({})

  const [busyRequestId, setBusyRequestId] =
    useState<string | null>(null)

  const [message, setMessage] = useState('')
  const [errorMessage, setErrorMessage] = useState('')

  const visibleRequests = useMemo(() => {
    if (statusFilter === 'all') return requests

    return requests.filter(
      (request) => request.status === statusFilter
    )
  }, [requests, statusFilter])

  const pendingCount = requests.filter(
    (request) => request.status === 'pending'
  ).length

  function updateAmount(request: RequestRow, value: string) {
    setVerifiedAmounts((current) => ({
      ...current,
      [request.id]: value,
    }))
  }

  function updateEndDate(request: RequestRow, value: string) {
    setEndDates((current) => ({
      ...current,
      [request.id]: value,
    }))
  }

  async function handleApprove(request: RequestRow) {
    if (request.status !== 'pending') {
      setErrorMessage('لا يمكن اعتماد طلب تمت مراجعته.')
      return
    }

    const amountText =
      verifiedAmounts[request.id] ??
      String(
        request.amount_due_egp ??
        request.claimed_amount_egp ??
        ''
      )

    const verifiedAmount = Number(amountText)

    if (
      !amountText.trim() ||
      !Number.isFinite(verifiedAmount) ||
      verifiedAmount < 0
    ) {
      setErrorMessage('أدخل المبلغ المعتمد بشكل صحيح.')
      return
    }

    const endDate =
      endDates[request.id] ??
      getDateInputValue(request.current_subscription_ends_at)

    if (!endDate) {
      setErrorMessage('حدد تاريخ انتهاء الاشتراك.')
      return
    }

    const endDateValue = new Date(`${endDate}T23:59:59`)

    if (
      Number.isNaN(endDateValue.getTime()) ||
      endDateValue.getTime() <= Date.now()
    ) {
      setErrorMessage('تاريخ انتهاء الاشتراك يجب أن يكون في المستقبل.')
      return
    }

    const confirmed = window.confirm(
      `هل تؤكد اعتماد طلب ${getStoreName(request.dokkan_stores)} بالمبلغ ${formatAmount(verifiedAmount)}؟`
    )

    if (!confirmed) return

    setBusyRequestId(request.id)
    setErrorMessage('')
    setMessage('')

    try {
      await approveSubscriptionRequestAction({
        requestId: request.id,
        verifiedAmountEgp: verifiedAmount,
        subscriptionEndsAt: endDateValue.toISOString(),
        adminNotes: adminNotes[request.id] ?? '',
      })

      setRequests((current) =>
        current.map((item) =>
          item.id === request.id
            ? {
                ...item,
                status: 'approved',
                verified_amount_egp: verifiedAmount,
              }
            : item
        )
      )

      setMessage('تم اعتماد الطلب بنجاح.')
      setSelectedRequestId(null)
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'تعذر اعتماد الطلب.'
      )
    } finally {
      setBusyRequestId(null)
    }
  }

  async function handleReject(request: RequestRow) {
    if (request.status !== 'pending') {
      setErrorMessage('لا يمكن رفض طلب تمت مراجعته.')
      return
    }

    const reason = rejectionReasons[request.id]?.trim()

    if (!reason) {
      setErrorMessage('اكتب سبب رفض الطلب.')
      return
    }

    const confirmed = window.confirm(
      `هل تريد رفض طلب متجر ${getStoreName(request.dokkan_stores)}؟`
    )

    if (!confirmed) return

    setBusyRequestId(request.id)
    setErrorMessage('')
    setMessage('')

    try {
      await rejectSubscriptionRequestAction({
        requestId: request.id,
        rejectionReason: reason,
      })

      setRequests((current) =>
        current.map((item) =>
          item.id === request.id
            ? {
                ...item,
                status: 'rejected',
                rejection_reason: reason,
              }
            : item
        )
      )

      setMessage('تم رفض الطلب وتسجيل السبب.')
      setSelectedRequestId(null)
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'تعذر رفض الطلب.'
      )
    } finally {
      setBusyRequestId(null)
    }
  }

  return (
    <main className="min-h-screen bg-[#f7f9fc] p-4 text-slate-950 md:p-8" dir="rtl">
      <div className="mx-auto flex max-w-[1500px] flex-col gap-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-extrabold text-blue-700">
              DOKKAN Platform
            </p>

            <h1 className="mt-2 text-3xl font-extrabold">
              مراجعة طلبات الاشتراك
            </h1>

            <p className="mt-2 text-sm leading-7 text-slate-500">
              مراجعة إثباتات التحويل واعتماد أو رفض طلبات الاشتراك.
            </p>
          </div>

          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-3">
            <p className="text-xs font-bold text-amber-800">
              الطلبات قيد المراجعة
            </p>
            <p className="mt-1 text-2xl font-extrabold text-amber-900">
              {pendingCount.toLocaleString('ar-EG')}
            </p>
          </div>
        </header>

        {errorMessage && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700"
          >
            {errorMessage}
          </div>
        )}

        {message && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-700"
          >
            {message}
          </div>
        )}

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap gap-2">
            {FILTERS.map((filter) => {
              const active = statusFilter === filter.value

              return (
                <button
                  key={filter.value}
                  type="button"
                  onClick={() => {
                    setStatusFilter(filter.value)
                    setErrorMessage('')
                    setMessage('')
                  }}
                  className={`rounded-xl px-4 py-2.5 text-sm font-bold transition ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {filter.label}
                </button>
              )
            })}
          </div>
        </section>

        {visibleRequests.length === 0 ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
            <h2 className="font-extrabold text-slate-800">
              لا توجد طلبات في هذه الحالة
            </h2>
            <p className="mt-2 text-sm text-slate-500">
              ستظهر الطلبات هنا عند وصولها.
            </p>
          </section>
        ) : (
          <section className="flex flex-col gap-4">
            {visibleRequests.map((request) => {
              const isPending = request.status === 'pending'
              const isSelected =
                selectedRequestId === request.id
              const isBusy = busyRequestId === request.id

              const storeName = getStoreName(
                request.dokkan_stores
              )

              const storePhone = getStorePhone(
                request.dokkan_stores
              )

              const planName =
                PLAN_LABELS[request.requested_plan_code] ??
                request.requested_plan_code

              const defaultAmount =
                request.amount_due_egp ??
                request.claimed_amount_egp ??
                ''

              const currentAmount =
                verifiedAmounts[request.id] ??
                String(defaultAmount)

              const isUpgrade =
                request.request_type === 'upgrade'

              return (
                <article
                  key={request.id}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4 p-5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-extrabold">
                          {storeName}
                        </h2>

                        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">
                          {STATUS_LABELS[request.status] ??
                            request.status}
                        </span>
                      </div>

                      <p className="mt-2 text-sm text-slate-500">
                        {REQUEST_TYPE_LABELS[request.request_type] ??
                          request.request_type}
                        {' · '}
                        خطة {planName}
                      </p>

                      <p className="mt-2 break-all text-xs text-slate-400">
                        رقم الطلب: {request.id}
                      </p>
                    </div>

                    <div className="text-left">
                      <p className="text-xs text-slate-500">
                        المبلغ المعلن
                      </p>
                      <p className="mt-1 text-lg font-extrabold">
                        {formatAmount(request.claimed_amount_egp)}
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-3 border-t border-slate-100 bg-slate-50/70 p-5 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <p className="text-xs text-slate-500">
                        نوع الطلب
                      </p>
                      <p className="mt-1 text-sm font-bold">
                        {REQUEST_TYPE_LABELS[request.request_type] ??
                          request.request_type}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-slate-500">
                        دورة الاشتراك
                      </p>
                      <p className="mt-1 text-sm font-bold">
                        {request.billing_cycle === 'monthly'
                          ? 'شهري'
                          : request.billing_cycle ?? 'غير محدد'}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-slate-500">
                        تاريخ إنشاء الطلب
                      </p>
                      <p className="mt-1 text-sm font-bold">
                        {formatDate(request.created_at)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-slate-500">
                        تاريخ الإرسال
                      </p>
                      <p className="mt-1 text-sm font-bold">
                        {formatDate(request.submitted_at)}
                      </p>
                    </div>
                  </div>

                  {isUpgrade && (
                    <div className="grid gap-3 border-t border-slate-100 p-5 sm:grid-cols-3">
                      <div>
                        <p className="text-xs text-slate-500">
                          الخطة الحالية
                        </p>
                        <p className="mt-1 font-bold">
                          {PLAN_LABELS[request.current_plan_code ?? ''] ??
                            request.current_plan_code ??
                            'غير محددة'}
                        </p>
                      </div>

                      <div>
                        <p className="text-xs text-slate-500">
                          رصيد الترقية
                        </p>
                        <p className="mt-1 font-bold">
                          {formatAmount(request.upgrade_credit_egp)}
                        </p>
                      </div>

                      <div>
                        <p className="text-xs text-slate-500">
                          المبلغ المستحق حسب الحساب
                        </p>
                        <p className="mt-1 font-extrabold text-blue-700">
                          {formatAmount(request.amount_due_egp)}
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 p-5">
                    {request.proofSignedUrl ? (
                      <a
                        href={request.proofSignedUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center justify-center rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-bold text-blue-700 hover:bg-blue-100"
                      >
                        فتح إثبات الدفع
                      </a>
                    ) : (
                      <span className="text-sm text-slate-500">
                        لا يوجد رابط متاح لإثبات الدفع.
                      </span>
                    )}

                    {storePhone && (
                      <span className="text-sm text-slate-500">
                        هاتف المتجر: {storePhone}
                      </span>
                    )}

                    {isPending && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRequestId(
                            isSelected ? null : request.id
                          )
                          setErrorMessage('')
                          setMessage('')
                        }}
                        className="mr-auto rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
                      >
                        {isSelected
                          ? 'إغلاق المراجعة'
                          : 'مراجعة القرار'}
                      </button>
                    )}
                  </div>

                  {isSelected && isPending && (
                    <div className="border-t border-slate-200 bg-white p-5">
                      <h3 className="text-lg font-extrabold">
                        اعتماد أو رفض الطلب
                      </h3>

                      <div className="mt-5 grid gap-5 lg:grid-cols-2">
                        <div className="flex flex-col gap-2">
                          <label
                            htmlFor={`amount-${request.id}`}
                            className="text-sm font-bold text-slate-700"
                          >
                            المبلغ الذي تم التحقق منه بالجنيه
                          </label>

                          <input
                            id={`amount-${request.id}`}
                            type="number"
                            min="0"
                            step="0.01"
                            value={currentAmount}
                            onChange={(event) =>
                              updateAmount(
                                request,
                                event.target.value
                              )
                            }
                            disabled={isBusy}
                            className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-blue-500 disabled:bg-slate-100"
                          />
                        </div>

                        <div className="flex flex-col gap-2">
                          <label
                            htmlFor={`end-${request.id}`}
                            className="text-sm font-bold text-slate-700"
                          >
                            تاريخ انتهاء الاشتراك
                          </label>

                          <input
                            id={`end-${request.id}`}
                            type="date"
                            min={new Date().toISOString().slice(0, 10)}
                            value={
                              endDates[request.id] ??
                              getDateInputValue(
                                request.current_subscription_ends_at
                              )
                            }
                            onChange={(event) =>
                              updateEndDate(
                                request,
                                event.target.value
                              )
                            }
                            disabled={isBusy || isUpgrade}
                            className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-blue-500 disabled:bg-slate-100"
                          />

                          {isUpgrade && (
                            <p className="text-xs leading-6 text-slate-500">
                              الترقية تحتفظ بتاريخ انتهاء الاشتراك الحالي،
                              وسيتم التحقق منه داخل قاعدة البيانات.
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="mt-5 flex flex-col gap-2">
                        <label
                          htmlFor={`notes-${request.id}`}
                          className="text-sm font-bold text-slate-700"
                        >
                          ملاحظات إدارية (اختياري)
                        </label>

                        <textarea
                          id={`notes-${request.id}`}
                          rows={3}
                          maxLength={1000}
                          value={adminNotes[request.id] ?? ''}
                          onChange={(event) =>
                            setAdminNotes((current) => ({
                              ...current,
                              [request.id]: event.target.value,
                            }))
                          }
                          disabled={isBusy}
                          placeholder="ملاحظات داخلية عن مراجعة الدفع..."
                          className="w-full resize-y rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-blue-500 disabled:bg-slate-100"
                        />
                      </div>

                      <div className="mt-5 flex flex-col gap-2">
                        <label
                          htmlFor={`reject-${request.id}`}
                          className="text-sm font-bold text-slate-700"
                        >
                          سبب الرفض (مطلوب عند الرفض)
                        </label>

                        <textarea
                          id={`reject-${request.id}`}
                          rows={2}
                          maxLength={1000}
                          value={rejectionReasons[request.id] ?? ''}
                          onChange={(event) =>
                            setRejectionReasons((current) => ({
                              ...current,
                              [request.id]: event.target.value,
                            }))
                          }
                          disabled={isBusy}
                          placeholder="اكتب سبب الرفض ليظهر في سجل الطلب..."
                          className="w-full resize-y rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-blue-500 disabled:bg-slate-100"
                        />
                      </div>

                      <div className="mt-6 flex flex-wrap gap-3">
                        <button
                          type="button"
                          onClick={() => void handleApprove(request)}
                          disabled={isBusy}
                          className="rounded-xl bg-emerald-600 px-5 py-3 text-sm font-extrabold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {isBusy
                            ? 'جارٍ تنفيذ العملية...'
                            : 'اعتماد وتفعيل الاشتراك'}
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleReject(request)}
                          disabled={isBusy}
                          className="rounded-xl border border-red-200 bg-red-50 px-5 py-3 text-sm font-extrabold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          رفض الطلب
                        </button>
                      </div>
                    </div>
                  )}

                  {request.status === 'rejected' &&
                    request.rejection_reason && (
                      <div className="border-t border-red-100 bg-red-50 p-5">
                        <p className="text-xs font-bold text-red-700">
                          سبب الرفض
                        </p>
                        <p className="mt-2 text-sm leading-7 text-red-800">
                          {request.rejection_reason}
                        </p>
                      </div>
                    )}

                  {request.status === 'approved' && (
                    <div className="border-t border-emerald-100 bg-emerald-50 p-5">
                      <p className="text-sm font-bold text-emerald-800">
                        المبلغ المعتمد: {formatAmount(request.verified_amount_egp)}
                      </p>
                      <p className="mt-1 text-xs text-emerald-700">
                        تاريخ المراجعة: {formatDate(request.reviewed_at)}
                      </p>
                    </div>
                  )}
                </article>
              )
            })}
          </section>
        )}
      </div>
    </main>
  )
}
