
'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  Search,
  Store,
  Users,
  GitBranch,
  CalendarDays,
  CreditCard,
  ArrowUpLeft,
  RefreshCw,
  X,
  Clock,
  Ban,
  AlertTriangle,
  CheckCircle2,
  Loader2,
} from 'lucide-react'
import {
  extendPlatformSubscriptionAction,
  cancelPlatformPaidSubscriptionAction,
} from '@/app/actions/platform-subscription-controls'

export type PlatformSubscription = {
  id: string
  name: string
  phone: string | null
  store_status: string
  subscription_status: string | null
  plan_code: string | null
  subscription_started_at: string | null
  subscription_ends_at: string | null
  free_transition_ends_at: string | null
  owner_email: string | null
  branch_count: number
  member_count: number
  created_at: string
}

type FilterType =
  | 'all'
  | 'active'
  | 'expired'
  | 'cancelled'
  | 'pending_payment'
  | 'none'

type OperationType = 'extend' | 'cancel'

const FILTERS: { value: FilterType; label: string }[] = [
  { value: 'all', label: 'كل الاشتراكات' },
  { value: 'active', label: 'نشطة' },
  { value: 'expired', label: 'منتهية' },
  { value: 'cancelled', label: 'ملغاة' },
  { value: 'pending_payment', label: 'بانتظار الدفع' },
  { value: 'none', label: 'بدون اشتراك مدفوع' },
]

function planLabel(code: string | null) {
  const labels: Record<string, string> = {
    free: 'Free',
    basic: 'Basic',
    professional: 'Professional',
    enterprise: 'Enterprise',
  }

  return code ? labels[code] ?? code : 'غير محددة'
}

function statusLabel(status: string | null) {
  const labels: Record<string, string> = {
    active: 'نشط',
    expired: 'منتهي',
    cancelled: 'ملغي',
    pending_payment: 'بانتظار الدفع',
    inactive: 'متوقف',
    trial: 'تجريبي',
  }

  return status ? labels[status] ?? status : 'بدون اشتراك'
}

function statusStyle(status: string | null) {
  if (status === 'active') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-100'
  }

  if (status === 'pending_payment') {
    return 'bg-amber-50 text-amber-700 border-amber-100'
  }

  if (status === 'expired' || status === 'cancelled') {
    return 'bg-red-50 text-red-700 border-red-100'
  }

  return 'bg-slate-100 text-slate-600 border-slate-200'
}

function formatDate(value: string | null) {
  if (!value) return 'غير محدد'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return 'غير محدد'
  }

  return date.toLocaleDateString('ar-EG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

function toLocalDateInput(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

function getMinimumExtensionDate(store: PlatformSubscription) {
  const minimum = new Date()
  minimum.setHours(0, 0, 0, 0)
  minimum.setDate(minimum.getDate() + 1)

  if (store.subscription_ends_at) {
    const currentEnd = new Date(store.subscription_ends_at)

    if (!Number.isNaN(currentEnd.getTime())) {
      currentEnd.setHours(0, 0, 0, 0)

      if (currentEnd >= minimum) {
        currentEnd.setDate(currentEnd.getDate() + 1)
        return toLocalDateInput(currentEnd)
      }
    }
  }

  return toLocalDateInput(minimum)
}

function dateInputToIso(value: string) {
  const [year, month, day] = value.split('-').map(Number)

  const date = new Date(
    year,
    month - 1,
    day,
    23,
    59,
    59,
    999,
  )

  return date.toISOString()
}

function isPaidSubscription(store: PlatformSubscription) {
  return (
    store.subscription_status === 'active' &&
    Boolean(store.plan_code) &&
    store.plan_code !== 'free'
  )
}

function isPaidPlan(store: PlatformSubscription) {
  return Boolean(store.plan_code) && store.plan_code !== 'free'
}

export default function SubscriptionsManager({
  stores,
}: {
  stores: PlatformSubscription[]
}) {
  const router = useRouter()

  const [filter, setFilter] = useState<FilterType>('all')
  const [search, setSearch] = useState('')

  const [selectedStore, setSelectedStore] =
    useState<PlatformSubscription | null>(null)

  const [operation, setOperation] =
    useState<OperationType | null>(null)

  const [reason, setReason] = useState('')
  const [endDate, setEndDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [operationError, setOperationError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')

  const counts = useMemo(() => {
    return {
      all: stores.length,
      active: stores.filter(
        (item) => item.subscription_status === 'active',
      ).length,
      expired: stores.filter(
        (item) => item.subscription_status === 'expired',
      ).length,
      cancelled: stores.filter(
        (item) => item.subscription_status === 'cancelled',
      ).length,
      pending_payment: stores.filter(
        (item) => item.subscription_status === 'pending_payment',
      ).length,
      none: stores.filter(
        (item) =>
          !item.subscription_status ||
          item.plan_code === 'free',
      ).length,
    }
  }, [stores])

  const filteredStores = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase()

    return stores.filter((store) => {
      const matchesFilter =
        filter === 'all' ||
        (filter === 'none'
          ? !store.subscription_status || store.plan_code === 'free'
          : store.subscription_status === filter)

      const searchableText = [
        store.name,
        store.phone ?? '',
        store.owner_email ?? '',
        store.id,
        store.plan_code ?? '',
      ]
        .join(' ')
        .toLowerCase()

      return (
        matchesFilter &&
        (!normalizedSearch ||
          searchableText.includes(normalizedSearch))
      )
    })
  }, [stores, filter, search])

  function openOperation(
    store: PlatformSubscription,
    type: OperationType,
  ) {
    setSelectedStore(store)
    setOperation(type)
    setReason('')
    setOperationError('')
    setSuccessMessage('')

    if (type === 'extend') {
      setEndDate(getMinimumExtensionDate(store))
    } else {
      setEndDate('')
    }
  }

  function closeOperation() {
    if (busy) return

    setSelectedStore(null)
    setOperation(null)
    setReason('')
    setEndDate('')
    setOperationError('')
  }

  async function submitOperation() {
    if (!selectedStore || !operation || busy) return

    const cleanReason = reason.trim()

    if (cleanReason.length < 5 || cleanReason.length > 500) {
      setOperationError('اكتب سببًا واضحًا من 5 إلى 500 حرف.')
      return
    }

    if (operation === 'extend') {
      if (!endDate) {
        setOperationError('اختر تاريخ انتهاء الاشتراك الجديد.')
        return
      }

      const selectedDate = new Date(`${endDate}T23:59:59`)

      if (Number.isNaN(selectedDate.getTime())) {
        setOperationError('تاريخ الانتهاء غير صحيح.')
        return
      }

      if (selectedDate.getTime() <= Date.now()) {
        setOperationError('يجب اختيار تاريخ في المستقبل.')
        return
      }

      if (selectedStore.subscription_ends_at) {
        const currentEnd = new Date(
          selectedStore.subscription_ends_at,
        )

        if (
          !Number.isNaN(currentEnd.getTime()) &&
          selectedDate.getTime() <= currentEnd.getTime()
        ) {
          setOperationError(
            'يجب أن يكون التاريخ الجديد بعد تاريخ الانتهاء الحالي.',
          )
          return
        }
      }
    }

    setBusy(true)
    setOperationError('')

    try {
      if (operation === 'extend') {
        await extendPlatformSubscriptionAction({
          storeId: selectedStore.id,
          subscriptionEndsAt: dateInputToIso(endDate),
          reason: cleanReason,
        })

        setSuccessMessage(
          `تم تمديد اشتراك متجر "${selectedStore.name}" بنجاح.`,
        )
      } else {
        await cancelPlatformPaidSubscriptionAction({
          storeId: selectedStore.id,
          reason: cleanReason,
        })

        setSuccessMessage(
          `تم تحويل متجر "${selectedStore.name}" إلى الخطة المجانية.`,
        )
      }

      setSelectedStore(null)
      setOperation(null)
      setReason('')
      setEndDate('')
      router.refresh()
    } catch (error) {
      setOperationError(
        error instanceof Error
          ? error.message
          : 'حدث خطأ غير متوقع أثناء تنفيذ العملية.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      {successMessage && (
        <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-800">
          <CheckCircle2 size={21} className="mt-0.5 shrink-0" />
          <div className="flex-1 text-sm font-bold">
            {successMessage}
          </div>
          <button
            type="button"
            onClick={() => setSuccessMessage('')}
            aria-label="إغلاق رسالة النجاح"
          >
            <X size={18} />
          </button>
        </div>
      )}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="إجمالي المتاجر"
          value={stores.length}
          icon={<Store size={21} />}
        />

        <StatCard
          title="الاشتراكات النشطة"
          value={counts.active}
          icon={<CreditCard size={21} />}
          accent="text-emerald-700"
        />

        <StatCard
          title="بانتظار الدفع"
          value={counts.pending_payment}
          icon={<CalendarDays size={21} />}
          accent="text-amber-700"
        />

        <StatCard
          title="منتهية أو ملغاة"
          value={counts.expired + counts.cancelled}
          icon={<RefreshCw size={21} />}
          accent="text-red-700"
        />
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <h2 className="text-xl font-black">
              قائمة اشتراكات المتاجر
            </h2>

            <p className="mt-2 text-sm text-slate-500">
              ابحث باسم المتجر أو البريد الإلكتروني أو رقم الهاتف.
            </p>
          </div>

          <div className="relative w-full lg:max-w-md">
            <Search
              size={19}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400"
            />

            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="بحث عن متجر أو بريد إلكتروني..."
              className="w-full rounded-xl border border-slate-200 py-3 pr-11 pl-4 text-sm outline-none transition focus:border-[#159B9B] focus:ring-2 focus:ring-[#159B9B]/10"
            />
          </div>
        </div>

        <div className="mt-6 flex flex-wrap gap-2">
          {FILTERS.map((item) => {
            const selected = filter === item.value

            return (
              <button
                key={item.value}
                type="button"
                onClick={() => setFilter(item.value)}
                className={`rounded-xl border px-4 py-2.5 text-sm font-bold transition ${
                  selected
                    ? 'border-[#159B9B] bg-[#E7F7F5] text-[#117D7D]'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {item.label}
                <span className="mr-2 text-xs opacity-70">
                  {counts[item.value]}
                </span>
              </button>
            )
          })}
        </div>
      </section>

      <section className="space-y-4">
        {filteredStores.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <Store
              size={35}
              className="mx-auto text-slate-300"
            />

            <p className="mt-4 font-extrabold text-slate-700">
              لا توجد نتائج مطابقة
            </p>

            <p className="mt-2 text-sm text-slate-500">
              جرّب تغيير البحث أو اختيار حالة أخرى.
            </p>
          </div>
        ) : (
          filteredStores.map((store) => (
            <article
              key={store.id}
              className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:shadow-md"
            >
              <div className="flex flex-col justify-between gap-4 p-5 lg:flex-row lg:items-center">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-black text-[#142B45]">
                      {store.name}
                    </h3>

                    <span
                      className={`rounded-full border px-3 py-1 text-xs font-extrabold ${statusStyle(
                        store.subscription_status,
                      )}`}
                    >
                      {statusLabel(store.subscription_status)}
                    </span>

                    <span className="rounded-full bg-[#E7F7F5] px-3 py-1 text-xs font-extrabold text-[#117D7D]">
                      {planLabel(store.plan_code)}
                    </span>
                  </div>

                  <p className="mt-2 break-all text-sm text-slate-500">
                    {store.owner_email || 'البريد الإلكتروني غير متاح'}
                  </p>

                  <p className="mt-1 text-sm text-slate-500">
                    {store.phone || 'لا يوجد هاتف مسجل'}
                  </p>
                </div>

                <Link
                  href={`/platform/stores/${store.id}`}
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#102A43] px-5 py-3 text-sm font-extrabold text-white transition hover:bg-[#173D59]"
                >
                  تفاصيل المتجر
                  <ArrowUpLeft size={17} />
                </Link>
              </div>

              <div className="grid gap-4 border-t border-slate-100 bg-slate-50/70 p-5 sm:grid-cols-2 xl:grid-cols-4">
                <InfoItem
                  icon={<CalendarDays size={17} />}
                  label="بداية الاشتراك"
                  value={formatDate(store.subscription_started_at)}
                />

                <InfoItem
                  icon={<CalendarDays size={17} />}
                  label="نهاية الاشتراك"
                  value={formatDate(store.subscription_ends_at)}
                />

                <InfoItem
                  icon={<GitBranch size={17} />}
                  label="عدد الفروع"
                  value={String(store.branch_count ?? 0)}
                />

                <InfoItem
                  icon={<Users size={17} />}
                  label="عدد الأعضاء"
                  value={String(store.member_count ?? 0)}
                />
              </div>

              {store.plan_code === 'free' && (
                <div className="border-t border-slate-100 px-5 py-3 text-xs leading-6 text-slate-500">
                  هذا المتجر يستخدم الخطة المجانية الدائمة.
                  {store.free_transition_ends_at
                    ? ` نهاية الفترة الانتقالية: ${formatDate(
                        store.free_transition_ends_at,
                      )}`
                    : ''}
                </div>
              )}

              {isPaidSubscription(store) &&
                store.subscription_ends_at && (
                  <div className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
                    حالة المتجر التشغيلية:{' '}
                    {store.store_status === 'active'
                      ? 'نشط'
                      : 'متوقف'}
                  </div>
                )}

              {isPaidPlan(store) && (
                <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 bg-white p-5">
                  {isPaidSubscription(store) && (
                    <button
                      type="button"
                      onClick={() => openOperation(store, 'extend')}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#E7F7F5] px-4 py-3 text-sm font-extrabold text-[#117D7D] transition hover:bg-[#D5F0ED]"
                    >
                      <Clock size={17} />
                      تمديد الاشتراك
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => openOperation(store, 'cancel')}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-extrabold text-red-700 transition hover:bg-red-100"
                  >
                    <Ban size={17} />
                    إلغاء المدفوع والتحويل إلى Free
                  </button>
                </div>
              )}
            </article>
          ))
        )}
      </section>

      <p className="text-xs leading-6 text-slate-500">
        التمديد والإلغاء يسجلان في سجل تدقيق المنصة. تغيير الخطة المدفوعة
        يتم من خلال طلب ترقية وإثبات دفع وموافقة مالك المنصة.
      </p>

      {selectedStore && operation && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="subscription-operation-title"
        >
          <div className="my-auto w-full max-w-lg overflow-hidden rounded-3xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 p-5">
              <div>
                <h2
                  id="subscription-operation-title"
                  className="text-lg font-black text-[#142B45]"
                >
                  {operation === 'extend'
                    ? 'تمديد الاشتراك'
                    : 'إلغاء الاشتراك المدفوع'}
                </h2>

                <p className="mt-1 text-sm text-slate-500">
                  {selectedStore.name}
                </p>
              </div>

              <button
                type="button"
                onClick={closeOperation}
                disabled={busy}
                className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 disabled:opacity-40"
                aria-label="إغلاق"
              >
                <X size={21} />
              </button>
            </div>

            <div className="space-y-5 p-5">
              {operation === 'extend' ? (
                <>
                  <div className="rounded-2xl border border-[#BCE8E2] bg-[#F0FAF8] p-4">
                    <div className="flex items-start gap-3">
                      <Clock
                        size={21}
                        className="mt-0.5 shrink-0 text-[#117D7D]"
                      />

                      <div>
                        <p className="font-extrabold text-[#142B45]">
                          تمديد مدة الاشتراك
                        </p>

                        <p className="mt-1 text-sm leading-6 text-slate-600">
                          سيتم تحديث تاريخ انتهاء الاشتراك فقط،
                          مع الاحتفاظ بالخطة الحالية وتسجيل سبب التمديد.
                        </p>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="subscription-end-date"
                      className="mb-2 block text-sm font-bold text-slate-700"
                    >
                      تاريخ الانتهاء الجديد
                    </label>

                    <input
                      id="subscription-end-date"
                      type="date"
                      min={getMinimumExtensionDate(selectedStore)}
                      value={endDate}
                      onChange={(event) => setEndDate(event.target.value)}
                      disabled={busy}
                      className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none transition focus:border-[#159B9B] focus:ring-2 focus:ring-[#159B9B]/10"
                    />

                    <p className="mt-2 text-xs text-slate-500">
                      يجب أن يكون التاريخ بعد تاريخ الانتهاء الحالي.
                    </p>
                  </div>
                </>
              ) : (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                  <div className="flex items-start gap-3">
                    <AlertTriangle
                      size={22}
                      className="mt-0.5 shrink-0 text-amber-700"
                    />

                    <div className="space-y-2">
                      <p className="font-extrabold text-amber-900">
                        تأكيد التحويل إلى الخطة المجانية
                      </p>

                      <p className="text-sm leading-6 text-amber-900">
                        سيتم إلغاء الاشتراك المدفوع فورًا وتحويل المتجر
                        إلى Free الدائمة.
                      </p>

                      <ul className="list-disc space-y-1 pr-5 text-sm leading-6 text-amber-900">
                        <li>لن يتم حذف المنتجات أو الفواتير أو المخزون.</li>
                        <li>لن تتغير حالة تشغيل المتجر.</li>
                        <li>
                          العناصر التي تتجاوز حدود Free لن تحذف تلقائيًا.
                        </li>
                        <li>
                          ستطبق حدود الخطة المجانية على الاستخدام.
                        </li>
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="subscription-operation-reason"
                  className="mb-2 block text-sm font-bold text-slate-700"
                >
                  سبب العملية <span className="text-red-600">*</span>
                </label>

                <textarea
                  id="subscription-operation-reason"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  disabled={busy}
                  rows={3}
                  maxLength={500}
                  placeholder={
                    operation === 'extend'
                      ? 'اكتب سبب تمديد الاشتراك...'
                      : 'اكتب سبب إلغاء الاشتراك والتحويل إلى Free...'
                  }
                  className="w-full resize-y rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none transition focus:border-[#159B9B] focus:ring-2 focus:ring-[#159B9B]/10"
                />

                <p className="mt-1 text-left text-xs text-slate-400">
                  {reason.trim().length} / 500
                </p>
              </div>

              {operationError && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-bold leading-6 text-red-700">
                  {operationError}
                </div>
              )}

              <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row">
                <button
                  type="button"
                  onClick={closeOperation}
                  disabled={busy}
                  className="flex-1 rounded-xl border border-slate-200 px-4 py-3 text-sm font-extrabold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
                >
                  رجوع
                </button>

                <button
                  type="button"
                  onClick={submitOperation}
                  disabled={
                    busy ||
                    reason.trim().length < 5 ||
                    (operation === 'extend' && !endDate)
                  }
                  className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-extrabold text-white transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    operation === 'extend'
                      ? 'bg-[#117D7D] hover:bg-[#0D6B6B]'
                      : 'bg-red-600 hover:bg-red-700'
                  }`}
                >
                  {busy ? (
                    <>
                      <Loader2 size={18} className="animate-spin" />
                      جارٍ التنفيذ...
                    </>
                  ) : operation === 'extend' ? (
                    <>
                      <Clock size={18} />
                      تأكيد التمديد
                    </>
                  ) : (
                    <>
                      <Ban size={18} />
                      تأكيد الإلغاء والتحويل
                    </>
                  )}
                </button>
              </div>

              <p className="text-center text-xs leading-5 text-slate-400">
                سيتم تسجيل العملية وسببها في سجل تدقيق المنصة.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function StatCard({
  title,
  value,
  icon,
  accent = 'text-[#159B9B]',
}: {
  title: string
  value: number
  icon: React.ReactNode
  accent?: string
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className={`mb-4 ${accent}`}>{icon}</div>

      <p className="text-sm font-bold text-slate-500">
        {title}
      </p>

      <p className="mt-2 text-3xl font-black text-[#142B45]">
        {value.toLocaleString('ar-EG')}
      </p>
    </div>
  )
}

function InfoItem({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode
  label: string
  value: string
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="mt-0.5 text-[#159B9B]">{icon}</div>

      <div>
        <p className="text-xs font-bold text-slate-500">
          {label}
        </p>

        <p className="mt-1 text-sm font-extrabold text-[#142B45]">
          {value}
        </p>
      </div>
    </div>
  )
}
