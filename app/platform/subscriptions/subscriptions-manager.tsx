
'use client'

import { useMemo, useState } from 'react'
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
} from 'lucide-react'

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

function isPaidSubscription(store: PlatformSubscription) {
  return (
    store.subscription_status === 'active' &&
    store.plan_code !== 'free'
  )
}

export default function SubscriptionsManager({
  stores,
}: {
  stores: PlatformSubscription[]
}) {
  const [filter, setFilter] = useState<FilterType>('all')
  const [search, setSearch] = useState('')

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

  return (
    <div className="space-y-6">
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
            </article>
          ))
        )}
      </section>

      <p className="text-xs leading-6 text-slate-500">
        هذه الشاشة للعرض والمتابعة فقط في هذه المرحلة.
        لا يتم تعديل أو إلغاء أي اشتراك من خلالها.
      </p>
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
