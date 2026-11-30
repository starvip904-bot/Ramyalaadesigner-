
import Link from 'next/link'
import {
  Building2,
  CalendarDays,
  Store,
  Users,
  ArrowLeft,
} from 'lucide-react'
import { requirePlatformOwner } from '@/lib/tenant-context'
import {
  PLAN_CODES,
  PLAN_DEFINITIONS,
  type PlanCode,
} from '@/lib/subscription-plans'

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

function formatDate(value: string | null) {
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

  const normalized = code.toLowerCase()

  if (PLAN_CODES.includes(normalized as PlanCode)) {
    return PLAN_DEFINITIONS[normalized as PlanCode].name
  }

  return 'خطة قديمة تحتاج إلى مراجعة'
}

function getStatusLabel(status: string | null) {
  switch (status) {
    case 'active':
      return 'نشط'
    case 'pending':
    case 'pending_payment':
      return 'قيد المراجعة'
    case 'expired':
      return 'منتهي'
    case 'cancelled':
      return 'ملغي'
    case 'paused':
      return 'متوقف مؤقتًا'
    default:
      return status || 'بدون اشتراك'
  }
}

function getStatusStyle(status: string | null) {
  switch (status) {
    case 'active':
      return 'bg-emerald-50 text-emerald-700'
    case 'pending':
    case 'pending_payment':
      return 'bg-amber-50 text-amber-700'
    case 'expired':
    case 'cancelled':
    case 'paused':
      return 'bg-rose-50 text-rose-700'
    default:
      return 'bg-slate-100 text-slate-600'
  }
}

export default async function PlatformStoresPage() {
  const { supabase } = await requirePlatformOwner()

  const { data, error } = await supabase.rpc(
    'dokkan_platform_stores'
  )

  const stores = (data ?? []) as PlatformStore[]

  return (
    <main className="space-y-6">
      <header className="rounded-3xl bg-slate-950 p-6 text-white shadow-lg md:p-8">
        <p className="text-sm font-bold text-blue-300">
          DOKKAN PLATFORM
        </p>

        <h1 className="mt-3 text-2xl font-extrabold md:text-3xl">
          إدارة المتاجر
        </h1>

        <p className="mt-3 text-sm leading-7 text-slate-300">
          استعرض المتاجر المسجلة وافتح صفحة التفاصيل لمراجعة
          بيانات المتجر والمالك والأعضاء والاشتراك.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-slate-500">
              إجمالي المتاجر
            </span>
            <Building2 className="text-blue-600" size={21} />
          </div>
          <p className="mt-3 text-3xl font-extrabold">
            {formatNumber(stores.length)}
          </p>
        </div>

        <Link
          href="/platform/subscribers"
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-blue-300 hover:bg-blue-50"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-slate-500">
              دليل المشتركين
            </span>
            <Users className="text-blue-600" size={21} />
          </div>
          <p className="mt-3 font-extrabold text-blue-700">
            عرض حسابات المشتركين
          </p>
          <p className="mt-2 text-xs text-slate-500">
            بيانات المالكين والأعضاء المرتبطين بالمتاجر
          </p>
        </Link>
      </div>

      {error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm leading-7 text-rose-700">
          تعذر تحميل قائمة المتاجر. لم يتم إجراء أي تغيير على
          بيانات المتاجر.
        </div>
      ) : (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
            <div>
              <h2 className="text-lg font-extrabold">
                المتاجر المسجلة
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                إجمالي المتاجر: {formatNumber(stores.length)}
              </p>
            </div>

            <span className="flex items-center gap-2 rounded-xl bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700">
              <Store size={16} />
              قائمة المتاجر
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] text-right text-sm">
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
                {stores.map((store) => (
                  <tr
                    key={store.id}
                    className="border-t border-slate-100 hover:bg-slate-50"
                  >
                    <td className="p-4 font-extrabold">
                      {store.name || 'متجر بدون اسم'}
                    </td>

                    <td className="p-4">
                      <span className={`inline-flex rounded-full px-3 py-2 text-xs font-bold ${getStatusStyle(store.subscription_status)}`}>
                        {getStatusLabel(store.subscription_status)}
                      </span>
                    </td>

                    <td className="p-4 font-bold text-blue-700">
                      {getPlanName(store.plan_code)}
                    </td>

                    <td className="p-4">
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
                        className="inline-flex items-center gap-2 rounded-xl bg-slate-950 px-3 py-2 text-xs font-bold text-white transition hover:bg-blue-700"
                      >
                        التفاصيل
                        <ArrowLeft size={14} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {stores.length === 0 && (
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
        </section>
      )}
    </main>
  )
}
