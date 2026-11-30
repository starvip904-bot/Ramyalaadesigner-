
import {
  Activity,
  Building2,
  CalendarDays,
  CreditCard,
  Download,
  ShieldCheck,
  Store,
  Users,
  Wallet,
} from 'lucide-react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import PlatformPlanSettingsEditor from '@/components/platform-plan-settings-editor'
import {
  PLAN_DEFINITIONS,
  PLAN_CODES,
  type PlanCode,
} from '@/lib/subscription-plans'
import { requirePlatformOwner } from '@/lib/tenant-context'

type PlatformStore = {
  id: string
  name: string
  subscription_status: string | null
  plan_code: string | null
  member_count: number
  created_at: string
}

function formatNumber(value: unknown) {
  const number = Number(value)

  return Number.isFinite(number)
    ? number.toLocaleString('ar-EG')
    : '—'
}

function formatDate(value: string | null | undefined) {
  if (!value) return 'غير متاح'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return 'غير متاح'

  return date.toLocaleDateString('ar-EG', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

function getPlanName(code: string | null) {
  if (!code) return 'غير محددة'

  const normalizedCode = code.toLowerCase()

  if (PLAN_CODES.includes(normalizedCode as PlanCode)) {
    return PLAN_DEFINITIONS[normalizedCode as PlanCode].name
  }

  return 'خطة قديمة تحتاج إلى مراجعة'
}

function getStatusLabel(status: string | null) {
  switch (status) {
    case 'active':
      return 'نشط'
    case 'pending':
      return 'قيد المراجعة'
    case 'expired':
      return 'منتهي'
    case 'cancelled':
      return 'ملغي'
    case 'paused':
      return 'متوقف مؤقتًا'
    case 'suspended':
      return 'موقوف'
    default:
      return status || 'بدون اشتراك'
  }
}

function getStatusStyle(status: string | null) {
  switch (status) {
    case 'active':
      return 'bg-emerald-50 text-emerald-700 ring-emerald-200'
    case 'pending':
      return 'bg-amber-50 text-amber-700 ring-amber-200'
    case 'expired':
    case 'cancelled':
    case 'paused':
    case 'suspended':
      return 'bg-rose-50 text-rose-700 ring-rose-200'
    default:
      return 'bg-slate-100 text-slate-600 ring-slate-200'
  }
}

const navigationItems = [
  {
    label: 'نظرة عامة',
    href: '#overview',
    icon: Activity,
  },
  {
    label: 'إدارة المتاجر',
    href: '#stores',
    icon: Store,
  },
  {
    label: 'الخطط والأسعار',
    href: '#plans',
    icon: Wallet,
  },
  {
    label: 'طلبات الاشتراك',
    href: '/platform/subscription-requests',
    icon: CreditCard,
  },
  {
    label: 'أدوات المنصة',
    href: '#tools',
    icon: ShieldCheck,
  },
]

function PlatformNavigation() {
  return (
    <>
      {/* تنقل الكمبيوتر */}
      <aside className="hidden w-[260px] shrink-0 md:block">
        <div className="sticky top-5 flex max-h-[calc(100vh-40px)] flex-col overflow-y-auto rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <Link href="/platform" className="mb-8 flex items-center gap-3">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-slate-950 text-white">
              <ShieldCheck size={25} />
            </span>

            <span>
              <span className="block text-lg font-extrabold text-slate-950">
                DOKKAN
              </span>
              <span className="block text-xs text-slate-500">
                إدارة المنصة
              </span>
            </span>
          </Link>

          <p className="mb-3 px-3 text-[11px] font-bold text-slate-400">
            القائمة الرئيسية
          </p>

          <nav className="flex flex-col gap-2">
            {navigationItems.map((item) => {
              const Icon = item.icon

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-bold text-slate-600 transition hover:bg-blue-50 hover:text-blue-700"
                >
                  <Icon size={19} />
                  {item.label}
                </Link>
              )
            })}
          </nav>

          <div className="mt-8 rounded-2xl bg-slate-950 p-4 text-white">
            <div className="flex items-center gap-2 text-sm font-bold">
              <ShieldCheck size={17} className="text-emerald-400" />
              حساب مالك المنصة
            </div>

            <p className="mt-2 text-xs leading-6 text-slate-300">
              هذه المنطقة مخصصة لإدارة منصة دكان والتحكم في إعداداتها.
            </p>
          </div>

          <div className="mt-auto pt-6 text-center text-[10px] text-slate-400">
            DOKKAN PLATFORM
          </div>
        </div>
      </aside>

      {/* تنقل الموبايل */}
      <div className="mb-4 md:hidden">
        <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
          <div className="mb-3 flex items-center gap-2 px-1">
            <span className="flex size-9 items-center justify-center rounded-xl bg-slate-950 text-white">
              <ShieldCheck size={19} />
            </span>

            <div>
              <p className="font-extrabold text-slate-950">DOKKAN</p>
              <p className="text-[10px] text-slate-500">
                لوحة مدير المنصة
              </p>
            </div>
          </div>

          <nav className="flex gap-2 overflow-x-auto pb-1">
            {navigationItems.map((item) => {
              const Icon = item.icon

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-700 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700"
                >
                  <Icon size={15} />
                  {item.label}
                </Link>
              )
            })}
          </nav>
        </div>
      </div>
    </>
  )
}

export default async function PlatformPage() {
  const { supabase } = await requirePlatformOwner().catch(() =>
    redirect('/dashboard')
  )

  const [overviewResult, storesResult] = await Promise.all([
    supabase.rpc('dokkan_platform_overview'),
    supabase.rpc('dokkan_platform_stores'),
  ])

  const overviewError = overviewResult.error
  const storesError = storesResult.error

  const overview = (overviewResult.data ?? {}) as Record<
    string,
    unknown
  >

  const platformStores = (storesResult.data ?? []) as PlatformStore[]

  const revenueValue = overviewError
    ? 'غير متاحة'
    : `${formatNumber(overview.revenue_egp)} ج.م`

  const approvedPaymentCount = overviewError
    ? 'غير متاح'
    : formatNumber(overview.approved_payment_count)

  const statCards = [
    {
      label: 'إجمالي المتاجر',
      value: overviewError ? 'غير متاح' : formatNumber(overview.stores),
      icon: Building2,
      description: 'عدد المتاجر المسجلة بالمنصة',
      iconStyle: 'bg-blue-50 text-blue-700',
    },
    {
      label: 'المستخدمون',
      value: overviewError ? 'غير متاح' : formatNumber(overview.users),
      icon: Users,
      description: 'حسابات المستخدمين',
      iconStyle: 'bg-violet-50 text-violet-700',
    },
    {
      label: 'العضويات',
      value: overviewError
        ? 'غير متاح'
        : formatNumber(overview.memberships),
      icon: Store,
      description: 'عضويات المتاجر المسجلة',
      iconStyle: 'bg-cyan-50 text-cyan-700',
    },
    {
      label: 'الاشتراكات النشطة',
      value: overviewError
        ? 'غير متاح'
        : formatNumber(overview.active_subscriptions),
      icon: Activity,
      description: 'حسب حالة الاشتراك المسجلة',
      iconStyle: 'bg-emerald-50 text-emerald-700',
    },
    {
      label: 'الإيرادات الفعلية',
      value: revenueValue,
      icon: Wallet,
      description: `عدد الدفعات المعتمدة: ${approvedPaymentCount}`,
      iconStyle: 'bg-amber-50 text-amber-700',
    },
  ]

  return (
    <main
      className="min-h-screen bg-[#f5f7fb] p-3 text-slate-950 sm:p-5 md:p-6"
      dir="rtl"
    >
      <div className="mx-auto flex max-w-[1700px] flex-col gap-5 md:flex-row md:items-start md:gap-6">

        <PlatformNavigation />

        <div className="min-w-0 flex-1 space-y-7">

          {/* رأس الصفحة */}
          <header className="overflow-hidden rounded-3xl bg-slate-950 p-5 text-white shadow-lg sm:p-7">
            <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
              <div>
                <div className="flex items-center gap-2 text-xs font-bold text-blue-300">
                  <ShieldCheck size={18} />
                  DOKKAN PLATFORM
                </div>

                <h1 className="mt-4 text-2xl font-extrabold sm:text-3xl">
                  لوحة مدير المنصة
                </h1>

                <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-300">
                  مركز التحكم الرئيسي لإدارة المتاجر والمستخدمين
                  والاشتراكات والخطط وإعدادات منصة دكان.
                </p>
              </div>

              <div className="flex items-center gap-2 self-start rounded-full border border-emerald-400/30 bg-emerald-400/10 px-4 py-2 text-xs font-bold text-emerald-300">
                <ShieldCheck size={16} />
                صلاحية مدير المنصة مفعّلة
              </div>
            </div>
          </header>

          {/* نظرة عامة */}
          <section id="overview" className="scroll-mt-6">
            <div className="mb-4">
              <h2 className="text-xl font-extrabold">
                نظرة عامة على المنصة
              </h2>

              <p className="mt-1 text-sm text-slate-500">
                متابعة المؤشرات الرئيسية وحالة المنصة الحالية.
              </p>
            </div>

            {overviewError && (
              <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-800">
                تعذر تحميل بعض إحصائيات المنصة. يمكنك مراجعة قائمة
                المتاجر أدناه، وقد تظهر بعض الأرقام كغير متاحة.
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
              {statCards.map((stat) => {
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

                      <span
                        className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${stat.iconStyle}`}
                      >
                        <Icon size={20} />
                      </span>
                    </div>

                    <p className="mt-5 text-2xl font-extrabold tracking-tight">
                      {stat.value}
                    </p>

                    <p className="mt-2 text-xs leading-5 text-slate-400">
                      {stat.description}
                    </p>
                  </article>
                )
              })}
            </div>
          </section>

          {/* الخطط والأسعار */}
          <section id="plans" className="scroll-mt-6">
            <div className="mb-4">
              <h2 className="text-xl font-extrabold">
                الخطط والأسعار
              </h2>

              <p className="mt-1 text-sm text-slate-500">
                إعدادات الخطط والأسعار والحدود الخاصة باشتراكات دكان.
              </p>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-5">
              <PlatformPlanSettingsEditor />
            </div>
          </section>

          {/* المتاجر */}
          <section
            id="stores"
            className="scroll-mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
          >
            <div className="flex flex-col justify-between gap-4 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:p-6">
              <div>
                <h2 className="text-xl font-extrabold">
                  إدارة المتاجر
                </h2>

                <p className="mt-2 text-sm text-slate-500">
                  متابعة بيانات المتاجر وحالة اشتراكاتها.
                </p>
              </div>

              <button
                type="button"
                disabled
                title="التصدير غير متاح في هذه المرحلة"
                className="inline-flex cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-400"
              >
                <Download size={17} />
                التصدير قريبًا
              </button>
            </div>

            {storesError ? (
              <div className="p-8 text-center">
                <p className="font-bold text-rose-700">
                  تعذر تحميل قائمة المتاجر.
                </p>

                <p className="mt-2 text-sm text-slate-500">
                  يرجى مراجعة اتصال قاعدة البيانات وصلاحيات الوصول.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-5 py-3 text-xs font-bold text-slate-500">
                  <Store size={15} />
                  عدد المتاجر المعروضة: {formatNumber(platformStores.length)}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[800px] text-right text-sm">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="p-4 font-bold">اسم المتجر</th>
                        <th className="p-4 font-bold">حالة الاشتراك</th>
                        <th className="p-4 font-bold">الخطة</th>
                        <th className="p-4 font-bold">الأعضاء</th>
                        <th className="p-4 font-bold">تاريخ الإنشاء</th>
                        <th className="p-4 font-bold">التفاصيل</th>
                      </tr>
                    </thead>

                    <tbody>
                      {platformStores.map((store) => (
                        <tr
                          key={store.id}
                          className="border-t border-slate-100 transition hover:bg-slate-50"
                        >
                          <td className="p-4 font-extrabold text-slate-800">
                            {store.name || 'متجر بدون اسم'}
                          </td>

                          <td className="p-4">
                            <span
                              className={`inline-flex rounded-full px-3 py-1.5 text-xs font-bold ring-1 ring-inset ${getStatusStyle(
                                store.subscription_status
                              )}`}
                            >
                              {getStatusLabel(store.subscription_status)}
                            </span>
                          </td>

                          <td className="p-4 font-bold text-blue-700">
                            {getPlanName(store.plan_code)}
                          </td>

                          <td className="p-4 font-semibold">
                            {formatNumber(store.member_count)}
                          </td>

                          <td className="p-4 text-slate-500">
                            <span className="inline-flex items-center gap-2">
                              <CalendarDays size={15} />
                              {formatDate(store.created_at)}
                            </span>
                          </td>

                          <td className="p-4">
                            <Link
                              href={`/platform/stores/${store.id}`}
                              className="inline-flex items-center justify-center rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 transition hover:bg-blue-100"
                            >
                              عرض التفاصيل
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  {platformStores.length === 0 && (
                    <div className="p-10 text-center">
                      <Building2
                        size={32}
                        className="mx-auto text-slate-300"
                      />

                      <p className="mt-3 font-bold text-slate-600">
                        لا توجد متاجر مسجلة للعرض.
                      </p>
                    </div>
                  )}
                </div>
              </>
            )}
          </section>

          {/* أدوات المنصة */}
          <section id="tools" className="scroll-mt-6">
            <div className="mb-4">
              <h2 className="text-xl font-extrabold">
                أدوات إدارة المنصة
              </h2>

              <p className="mt-1 text-sm text-slate-500">
                الوصول إلى أقسام الإدارة المتاحة حاليًا.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">

              <Link
                href="#stores"
                className="rounded-2xl border border-blue-200 bg-white p-5 transition hover:border-blue-400 hover:bg-blue-50"
              >
                <span className="flex size-10 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
                  <Store size={20} />
                </span>

                <h3 className="mt-4 font-extrabold">
                  قائمة المتاجر
                </h3>

                <p className="mt-2 text-xs leading-6 text-slate-500">
                  الانتقال إلى قائمة المتاجر المسجلة ومراجعة بياناتها.
                </p>

                <span className="mt-4 inline-block rounded-full bg-blue-50 px-3 py-1.5 text-[10px] font-bold text-blue-700">
                  عرض المتاجر
                </span>
              </Link>

              <Link
                href="/platform/subscription-requests"
                className="rounded-2xl border border-blue-200 bg-white p-5 transition hover:border-blue-400 hover:bg-blue-50"
              >
                <span className="flex size-10 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
                  <CreditCard size={20} />
                </span>

                <h3 className="mt-4 font-extrabold">
                  طلبات الاشتراك وإثباتات الدفع
                </h3>

                <p className="mt-2 text-xs leading-6 text-slate-500">
                  مراجعة صور التحويلات واعتماد الاشتراكات أو رفضها.
                </p>

                <span className="mt-4 inline-block rounded-full bg-blue-50 px-3 py-1.5 text-[10px] font-bold text-blue-700">
                  فتح إدارة الطلبات
                </span>
              </Link>

              <Link
                href="#plans"
                className="rounded-2xl border border-blue-200 bg-white p-5 transition hover:border-blue-400 hover:bg-blue-50"
              >
                <span className="flex size-10 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
                  <Wallet size={20} />
                </span>

                <h3 className="mt-4 font-extrabold">
                  إعدادات الخطط والأسعار
                </h3>

                <p className="mt-2 text-xs leading-6 text-slate-500">
                  مراجعة أسعار الخطط وحدود الاستخدام والإعدادات الحالية.
                </p>

                <span className="mt-4 inline-block rounded-full bg-blue-50 px-3 py-1.5 text-[10px] font-bold text-blue-700">
                  إدارة الخطط
                </span>
              </Link>

              <article className="rounded-2xl border border-dashed border-slate-300 bg-white p-5">
                <span className="flex size-10 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                  <Users size={20} />
                </span>

                <h3 className="mt-4 font-extrabold">
                  إدارة المشتركين
                </h3>

                <p className="mt-2 text-xs leading-6 text-slate-500">
                  إدارة حسابات وعضويات المستخدمين بشكل مستقل.
                </p>

                <span className="mt-4 inline-block rounded-full bg-amber-50 px-3 py-1.5 text-[10px] font-bold text-amber-700">
                  قيد التطوير
                </span>
              </article>

              <article className="rounded-2xl border border-dashed border-slate-300 bg-white p-5">
                <span className="flex size-10 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                  <Activity size={20} />
                </span>

                <h3 className="mt-4 font-extrabold">
                  التقارير المالية
                </h3>

                <p className="mt-2 text-xs leading-6 text-slate-500">
                  تقارير تفصيلية للمدفوعات والإيرادات والفواتير.
                </p>

                <span className="mt-4 inline-block rounded-full bg-amber-50 px-3 py-1.5 text-[10px] font-bold text-amber-700">
                  قيد التطوير
                </span>
              </article>

            </div>
          </section>

          <footer className="rounded-xl border border-slate-200 bg-white p-4 text-center text-xs leading-6 text-slate-500">
            لوحة مدير منصة DOKKAN — إدارة الخطط والمتاجر وطلبات
            الاشتراك متاحة من الأقسام الحالية. ستتم إضافة باقي
            أدوات الإدارة على مراحل.
          </footer>

        </div>
      </div>
    </main>
  )
}
