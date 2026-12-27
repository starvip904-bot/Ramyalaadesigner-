'use client'

import { useState } from 'react'
import {
  Activity,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleUserRound,
  FileSearch,
  Loader2,
  RefreshCw,
  Search,
  Store,
  X,
} from 'lucide-react'

import {
  getPlatformAuditEventsAction,
  type PlatformAuditEvent,
} from '@/app/actions/platform-audit'

const PAGE_SIZE = 50

const ACTION_LABELS: Record<string, string> = {
  store_deactivated: 'إيقاف متجر',
  store_activated: 'تفعيل متجر',
  platform_subscription_extended: 'تمديد اشتراك',
  platform_paid_subscription_cancelled_to_free:
    'إلغاء الاشتراك المدفوع والتحويل إلى Free',
}

const ACTION_OPTIONS = [
  { value: '', label: 'كل الإجراءات' },
  { value: 'store_activated', label: 'تفعيل متجر' },
  { value: 'store_deactivated', label: 'إيقاف متجر' },
  {
    value: 'platform_subscription_extended',
    label: 'تمديد اشتراك',
  },
  {
    value: 'platform_paid_subscription_cancelled_to_free',
    label: 'التحويل إلى Free',
  },
]

function actionLabel(action: string) {
  return ACTION_LABELS[action] || action || 'إجراء غير محدد'
}

function formatDate(value: string) {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return 'تاريخ غير محدد'
  }

  return date.toLocaleString('ar-EG', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function jsonText(value: unknown) {
  if (value === null || value === undefined) {
    return 'لا توجد بيانات مسجلة'
  }

  try {
    return JSON.stringify(value, null, 2) ?? 'لا توجد بيانات'
  } catch {
    return 'تعذر عرض البيانات'
  }
}

function EntityLabel({
  event,
}: {
  event: PlatformAuditEvent
}) {
  if (event.entity_type === 'store') return 'متجر'
  if (event.entity_type === 'store_subscription') return 'اشتراك متجر'

  return event.entity_type || 'غير محدد'
}

function AuditEventCard({
  event,
}: {
  event: PlatformAuditEvent
}) {
  return (
    <article className="overflow-hidden rounded-2xl border border-[#E1EAED] bg-white shadow-sm transition hover:shadow-md">
      <div className="flex flex-col justify-between gap-4 p-5 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-[#E7F7F5] px-3 py-1.5 text-xs font-extrabold text-[#117F80]">
              {actionLabel(event.action)}
            </span>

            <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-600">
              {EntityLabel({ event })}
            </span>
          </div>

          <h3 className="mt-4 break-words text-base font-black text-[#142B45]">
            {event.store_name || 'عملية على مستوى المنصة'}
          </h3>

          {event.entity_id && (
            <p className="mt-1 break-all text-xs text-slate-400">
              معرّف العنصر: {event.entity_id}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2 rounded-xl bg-[#F5F9FA] px-3 py-2 text-xs font-bold text-slate-600">
          <CalendarDays size={16} className="text-[#159B9B]" />
          {formatDate(event.created_at)}
        </div>
      </div>

      <div className="grid gap-4 border-t border-slate-100 bg-slate-50/70 p-5 sm:grid-cols-2">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 text-[#159B9B]">
            <CircleUserRound size={19} />
          </span>

          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-500">
              منفذ العملية
            </p>

            <p className="mt-1 break-all text-sm font-extrabold text-[#142B45]">
              {event.actor_email || 'البريد الإلكتروني غير متاح'}
            </p>
          </div>
        </div>

        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 text-[#159B9B]">
            <Store size={19} />
          </span>

          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-500">
              نوع العنصر
            </p>

            <p className="mt-1 break-words text-sm font-extrabold text-[#142B45]">
              {event.entity_type || 'غير محدد'}
            </p>
          </div>
        </div>

        <div className="sm:col-span-2">
          <p className="text-xs font-bold text-slate-500">
            سبب العملية
          </p>

          <p className="mt-2 whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-white p-3 text-sm leading-7 text-slate-700">
            {event.reason || 'لم يتم تسجيل سبب لهذه العملية.'}
          </p>
        </div>
      </div>

      <div className="grid gap-3 border-t border-slate-100 p-4 md:grid-cols-2">
        <details className="group min-w-0 rounded-xl border border-slate-200 bg-white">
          <summary className="cursor-pointer list-none rounded-xl px-4 py-3 text-sm font-extrabold text-[#117F80] transition hover:bg-[#F4FAF9]">
            عرض البيانات قبل العملية
          </summary>

          <div className="border-t border-slate-100 p-3">
            <pre
              dir="ltr"
              className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[#102A43] p-3 text-left text-xs leading-6 text-[#D9F4EF]"
            >
              {jsonText(event.old_values)}
            </pre>
          </div>
        </details>

        <details className="group min-w-0 rounded-xl border border-slate-200 bg-white">
          <summary className="cursor-pointer list-none rounded-xl px-4 py-3 text-sm font-extrabold text-[#117F80] transition hover:bg-[#F4FAF9]">
            عرض البيانات بعد العملية
          </summary>

          <div className="border-t border-slate-100 p-3">
            <pre
              dir="ltr"
              className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[#102A43] p-3 text-left text-xs leading-6 text-[#D9F4EF]"
            >
              {jsonText(event.new_values)}
            </pre>
          </div>
        </details>
      </div>
    </article>
  )
}

export default function AuditManager({
  initialEvents,
  initialTotalCount,
}: {
  initialEvents: PlatformAuditEvent[]
  initialTotalCount: number
}) {
  const [events, setEvents] = useState(initialEvents)
  const [totalCount, setTotalCount] = useState(initialTotalCount)
  const [search, setSearch] = useState('')
  const [action, setAction] = useState('')
  const [page, setPage] = useState(0)
  const [busy, setBusy] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  const totalPages = Math.max(
    1,
    Math.ceil(totalCount / PAGE_SIZE),
  )

  async function loadEvents(nextPage: number) {
    if (busy) return

    setBusy(true)
    setErrorMessage('')

    try {
      const result = await getPlatformAuditEventsAction({
        search,
        action,
        limit: PAGE_SIZE,
        offset: nextPage * PAGE_SIZE,
      })

      setEvents(result.events)
      setTotalCount(result.totalCount)
      setPage(nextPage)
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'تعذر تحميل سجل العمليات.',
      )
    } finally {
      setBusy(false)
    }
  }

  function applyFilters() {
    void loadEvents(0)
  }

  function clearFilters() {
    if (busy) return

    setSearch('')
    setAction('')
    setErrorMessage('')
    setBusy(true)

    getPlatformAuditEventsAction({
      search: '',
      action: '',
      limit: PAGE_SIZE,
      offset: 0,
    })
      .then((result) => {
        setEvents(result.events)
        setTotalCount(result.totalCount)
        setPage(0)
      })
      .catch((error) => {
        setErrorMessage(
          error instanceof Error
            ? error.message
            : 'تعذر تحميل سجل العمليات.',
        )
      })
      .finally(() => {
        setBusy(false)
      })
  }

  return (
    <div className="space-y-6">
      <section className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-[#E1EAED] bg-[#F8FBFB] p-5">
          <div className="flex items-center gap-3 text-[#159B9B]">
            <Activity size={22} />
            <span className="text-sm font-bold text-slate-500">
              إجمالي العمليات المطابقة
            </span>
          </div>

          <p className="mt-3 text-3xl font-black tabular-nums text-[#142B45]">
            {totalCount.toLocaleString('ar-EG')}
          </p>
        </div>

        <div className="rounded-2xl border border-[#E1EAED] bg-[#F8FBFB] p-5">
          <div className="flex items-center gap-3 text-[#159B9B]">
            <FileSearch size={22} />
            <span className="text-sm font-bold text-slate-500">
              العمليات المعروضة
            </span>
          </div>

          <p className="mt-3 text-3xl font-black tabular-nums text-[#142B45]">
            {events.length.toLocaleString('ar-EG')}
          </p>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 md:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
          <div className="min-w-0 flex-1">
            <label
              htmlFor="audit-search"
              className="mb-2 block text-sm font-extrabold text-[#142B45]"
            >
              البحث في سجل العمليات
            </label>

            <div className="relative">
              <Search
                size={19}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400"
              />

              <input
                id="audit-search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') applyFilters()
                }}
                maxLength={150}
                placeholder="ابحث بالإجراء أو اسم المتجر أو البريد أو السبب..."
                className="w-full rounded-xl border border-slate-200 py-3 pr-11 pl-4 text-sm outline-none transition focus:border-[#159B9B] focus:ring-2 focus:ring-[#159B9B]/10"
              />
            </div>
          </div>

          <div className="w-full lg:w-64">
            <label
              htmlFor="audit-action"
              className="mb-2 block text-sm font-extrabold text-[#142B45]"
            >
              نوع الإجراء
            </label>

            <select
              id="audit-action"
              value={action}
              onChange={(event) => setAction(event.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm outline-none transition focus:border-[#159B9B] focus:ring-2 focus:ring-[#159B9B]/10"
            >
              {ACTION_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={applyFilters}
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#159B9B] px-5 py-3 text-sm font-extrabold text-white transition hover:bg-[#117F80] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? (
                <Loader2 size={17} className="animate-spin" />
              ) : (
                <Search size={17} />
              )}
              بحث
            </button>

            <button
              type="button"
              onClick={clearFilters}
              disabled={busy}
              aria-label="مسح البحث والفلاتر"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-600 transition hover:bg-slate-50 disabled:opacity-60"
            >
              <X size={17} />
              مسح
            </button>

            <button
              type="button"
              onClick={() => void loadEvents(page)}
              disabled={busy}
              aria-label="تحديث سجل العمليات"
              className="inline-flex items-center justify-center rounded-xl border border-slate-200 px-4 py-3 text-slate-600 transition hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw
                size={17}
                className={busy ? 'animate-spin' : ''}
              />
            </button>
          </div>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-bold leading-6 text-red-700"
          >
            {errorMessage}
          </div>
        )}
      </section>

      <section className="space-y-4">
        {busy && (
          <div className="flex items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white p-8 text-sm font-bold text-slate-500">
            <Loader2 size={20} className="animate-spin text-[#159B9B]" />
            جاري تحميل سجل العمليات...
          </div>
        )}

        {!busy && events.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <FileSearch
              size={38}
              className="mx-auto text-slate-300"
            />

            <h3 className="mt-4 font-black text-[#142B45]">
              لا توجد عمليات مسجلة
            </h3>

            <p className="mt-2 text-sm leading-6 text-slate-500">
              لم يتم العثور على عمليات مطابقة للبحث الحالي،
              أو لم يتم تسجيل عمليات إدارية حتى الآن.
            </p>
          </div>
        )}

        {!busy &&
          events.map((event) => (
            <AuditEventCard key={event.id} event={event} />
          ))}
      </section>

      {totalCount > PAGE_SIZE && (
        <nav
          aria-label="صفحات سجل العمليات"
          className="flex flex-col items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row"
        >
          <p className="text-sm font-bold text-slate-500">
            صفحة {page + 1} من {totalPages}
            <span className="mx-2 text-slate-300">|</span>
            إجمالي {totalCount.toLocaleString('ar-EG')} عملية
          </p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadEvents(page - 1)}
              disabled={busy || page === 0}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronRight size={17} />
              السابقة
            </button>

            <button
              type="button"
              onClick={() => void loadEvents(page + 1)}
              disabled={busy || page + 1 >= totalPages}
              className="inline-flex items-center gap-2 rounded-xl bg-[#142B45] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#203F5B] disabled:cursor-not-allowed disabled:opacity-40"
            >
              التالية
              <ChevronLeft size={17} />
            </button>
          </div>
        </nav>
      )}
    </div>
  )
}