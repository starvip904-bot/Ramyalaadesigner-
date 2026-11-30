
import {
  Activity,
  Building2,
  CreditCard,
  Users,
  Wallet,
} from 'lucide-react'
import Link from 'next/link'
import { requirePlatformOwner } from '@/lib/tenant-context'

function formatNumber(value: unknown) {
  const number = Number(value)

  return Number.isFinite(number)
    ? number.toLocaleString('ar-EG')
    : '—'
}

export default async function PlatformPage() {
  const { supabase } = await requirePlatformOwner()

  const { data, error } = await supabase.rpc(
    'dokkan_platform_overview'
  )

  const overview = (data ?? {}) as Record<string, unknown>

  const stats = [
    {
      label: 'إجمالي المتاجر',
      value: error ? 'غير متاح' : formatNumber(overview.stores),
      description: 'المتاجر المسجلة',
      icon: Building2,
      style: 'bg-blue-50 text-blue-700',
    },
    {
      label: 'المستخدمون',
      value: error ? 'غير متاح' : formatNumber(overview.users),
      description: 'حسابات المستخدمين',
      icon: Users,
      style: 'bg-violet-50 text-violet-700',
    },
    {
      label: 'العضويات',
      value: error ? 'غير متاح' : formatNumber(overview.memberships),
      description: 'عضويات المتاجر',
      icon: Activity,
      style: 'bg-cyan-50 text-cyan-700',
    },
    {
      label: 'الاشتراكات النشطة',
      value: error
        ? 'غير متاح'
        : formatNumber(overview.active_subscriptions),
      description: 'الاشتراكات الحالية',
      icon: CreditCard,
      style: 'bg-emerald-50 text-emerald-700',
    },
    {
      label: 'الإيرادات الفعلية',
      value: error
        ? 'غير متاح'
        : `${formatNumber(overview.revenue_egp)} ج.م`,
      description: `الدفعات المعتمدة: ${
        error
          ? 'غير متاح'
          : formatNumber(overview.approved_payment_count)
      }`,
      icon: Wallet,
      style: 'bg-amber-50 text-amber-700',
    },
  ]

  const shortcuts = [
    {
      title: 'إدارة المتاجر',
      description: 'عرض المتاجر المسجلة ومراجعة بياناتها.',
      href: '/platform/stores',
      icon: Building2,
    },
    {
      title: 'الخطط والأسعار',
      description: 'إدارة أسعار الخطط وحدود الاستخدام.',
      href: '/platform/plans',
      icon: Wallet,
    },
    {
      title: 'طلبات الاشتراك',
      description: 'مراجعة إثباتات الدفع واعتماد الاشتراكات.',
      href: '/platform/subscription-requests',
      icon: CreditCard,
    },
  ]

  return (
    <main className="space-y-7">
      <header className="rounded-3xl bg-slate-950 p-6 text-white shadow-lg md:p-8">
        <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
          <div>
            <p className="flex items-center gap-2 text-sm font-bold text-blue-300">
              <Activity size={17} />
              DOKKAN PLATFORM
            </p>

            <h1 className="mt-4 text-2xl font-extrabold md:text-3xl">
              نظرة عامة على المنصة
            </h1>

            <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-300">
              مركز متابعة وإدارة منصة دكان، ومراجعة مؤشرات
              المتاجر والمستخدمين والاشتراكات والإيرادات.
            </p>
          </div>

          <span className="flex w-fit items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-4 py-2 text-xs font-bold text-emerald-300">
            <Activity size={15} />
            حساب مالك المنصة
          </span>
        </div>
      </header>

      <section>
        <div className="mb-4">
          <h2 className="text-xl font-extrabold">
            مؤشرات المنصة
          </h2>

          <p className="mt-1 text-sm text-slate-500">
            ملخص الأرقام الرئيسية من قاعدة البيانات.
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            تعذر تحميل بعض الإحصائيات. حاول تحديث الصفحة.
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
          {stats.map((stat) => {
            const Icon = stat.icon

            return (
              <article
                key={stat.label}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-bold text-slate-600">
                    {stat.label}
                  </p>

                  <span className={`flex size-10 items-center justify-center rounded-xl ${stat.style}`}>
                    <Icon size={20} />
                  </span>
                </div>

                <p className="mt-5 text-2xl font-extrabold">
                  {stat.value}
                </p>

                <p className="mt-2 text-xs text-slate-400">
                  {stat.description}
                </p>
              </article>
            )
          })}
        </div>
      </section>

      <section>
        <div className="mb-4">
          <h2 className="text-xl font-extrabold">
            الوصول السريع
          </h2>

          <p className="mt-1 text-sm text-slate-500">
            اختر القسم الذي تريد إدارته.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shortcuts.map((item) => {
            const Icon = item.icon

            return (
              <Link
                key={item.href}
                href={item.href}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-blue-300 hover:bg-blue-50"
              >
                <span className="flex size-11 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                  <Icon size={21} />
                </span>

                <h3 className="mt-4 font-extrabold">
                  {item.title}
                </h3>

                <p className="mt-2 text-sm leading-6 text-slate-500">
                  {item.description}
                </p>

                <span className="mt-4 inline-block text-xs font-bold text-blue-700">
                  فتح القسم ←
                </span>
              </Link>
            )
          })}
        </div>
      </section>
    </main>
  )
}
