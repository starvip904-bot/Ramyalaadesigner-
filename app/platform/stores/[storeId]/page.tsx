
import Link from 'next/link'
import {
  ArrowRight,
  Building2,
  CalendarDays,
  Mail,
  Phone,
  ShieldCheck,
  Users,
} from 'lucide-react'
import { requirePlatformOwner } from '@/lib/tenant-context'
import {
  PLAN_CODES,
  PLAN_DEFINITIONS,
  type PlanCode,
} from '@/lib/subscription-plans'

type StoreMember = {
  id: string
  user_id: string
  display_name: string
  email: string | null
  role: string
  status: string
  created_at: string
}

type StoreDetails = {
  store: {
    id: string
    name: string
    phone: string | null
    status: string
    plan_code: string | null
    subscription_status: string | null
    subscription_started_at: string | null
    subscription_ends_at: string | null
    created_at: string
    updated_at: string
  }
  members: StoreMember[]
}

function formatDate(value: string | null) {
  if (!value) return 'غير محدد'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return 'غير محدد'

  return date.toLocaleString('ar-EG', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function planName(code: string | null) {
  if (!code) return 'غير محددة'

  const normalized = code.toLowerCase()

  if (PLAN_CODES.includes(normalized as PlanCode)) {
    return PLAN_DEFINITIONS[normalized as PlanCode].name
  }

  return 'خطة قديمة تحتاج إلى مراجعة'
}

function statusName(value: string | null) {
  const labels: Record<string, string> = {
    active: 'نشط',
    inactive: 'غير نشط',
    pending_payment: 'بانتظار الدفع',
    grace_period: 'فترة سماح',
    paused: 'متوقف مؤقتًا',
    cancelled: 'ملغي',
    expired: 'منتهي',
    invited: 'مدعو',
  }

  return value ? labels[value] || value : 'غير محدد'
}

function roleName(value: string) {
  const labels: Record<string, string> = {
    owner: 'مالك المتجر',
    admin: 'مدير',
    manager: 'مدير فرع',
    cashier: 'كاشير',
    stock_manager: 'مسؤول مخزن',
    viewer: 'مشاهد',
  }

  return labels[value] || value
}

export default async function PlatformStoreDetailsPage({
  params,
}: {
  params: Promise<{ storeId: string }>
}) {
  const { storeId } = await params
  const { supabase } = await requirePlatformOwner()

  const { data, error } = await supabase.rpc(
    'dokkan_platform_store_detail',
    {
      p_store_id: storeId,
    }
  )

  const details = data as StoreDetails | null
  const store = details?.store
  const members = details?.members ?? []

  return (
    <main className="space-y-6">
      <Link
        href="/platform/stores"
        className="inline-flex items-center gap-2 text-sm font-bold text-slate-600 hover:text-blue-700"
      >
        <ArrowRight size={17} />
        العودة إلى المتاجر
      </Link>

      {error || !store ? (
        <section className="rounded-2xl border border-rose-200 bg-rose-50 p-6">
          <h1 className="font-extrabold text-rose-800">
            تعذر تحميل تفاصيل المتجر
          </h1>
          <p className="mt-2 text-sm leading-7 text-rose-700">
            تأكد من وجود المتجر وصحة رابط الصفحة. لم يتم إجراء
            أي تعديل على بياناته.
          </p>
        </section>
      ) : (
        <>
          <header className="rounded-3xl bg-slate-950 p-6 text-white shadow-lg md:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-sm font-bold text-blue-300">
                  DOKKAN PLATFORM / STORE DETAILS
                </p>
                <h1 className="mt-3 text-2xl font-extrabold md:text-3xl">
                  {store.name}
                </h1>
                <p className="mt-3 text-sm text-slate-300">
                  رقم المتجر: {store.id}
                </p>
              </div>

              <span className="rounded-xl bg-white/10 px-4 py-2 text-sm font-bold">
                {statusName(store.status)}
              </span>
            </div>
          </header>

          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-2 text-slate-500">
                <Building2 size={18} />
                <span className="text-sm font-bold">اسم المتجر</span>
              </div>
              <p className="mt-3 font-extrabold">{store.name}</p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-2 text-slate-500">
                <Phone size={18} />
                <span className="text-sm font-bold">رقم الهاتف</span>
              </div>
              <p className="mt-3 font-extrabold" dir="ltr">
                {store.phone || 'غير مسجل'}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-2 text-slate-500">
                <ShieldCheck size={18} />
                <span className="text-sm font-bold">الخطة الحالية</span>
              </div>
              <p className="mt-3 font-extrabold text-blue-700">
                {planName(store.plan_code)}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-2 text-slate-500">
                <ShieldCheck size={18} />
                <span className="text-sm font-bold">حالة الاشتراك</span>
              </div>
              <p className="mt-3 font-extrabold">
                {statusName(store.subscription_status)}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-2 text-slate-500">
                <CalendarDays size={18} />
                <span className="text-sm font-bold">بداية الاشتراك</span>
              </div>
              <p className="mt-3 text-sm font-bold">
                {formatDate(store.subscription_started_at)}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-2 text-slate-500">
                <CalendarDays size={18} />
                <span className="text-sm font-bold">نهاية الاشتراك</span>
              </div>
              <p className="mt-3 text-sm font-bold">
                {formatDate(store.subscription_ends_at)}
              </p>
            </div>
          </section>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
              <div>
                <h2 className="text-lg font-extrabold">
                  أعضاء المتجر
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  الحسابات المرتبطة بهذا المتجر
                </p>
              </div>

              <span className="inline-flex items-center gap-2 rounded-xl bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700">
                <Users size={16} />
                {members.length.toLocaleString('ar-EG')} عضو
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-right text-sm">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="p-4 font-bold">الاسم</th>
                    <th className="p-4 font-bold">البريد الإلكتروني</th>
                    <th className="p-4 font-bold">الدور</th>
                    <th className="p-4 font-bold">الحالة</th>
                    <th className="p-4 font-bold">تاريخ الإضافة</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((member) => (
                    <tr
                      key={member.id}
                      className="border-t border-slate-100"
                    >
                      <td className="p-4 font-bold">
                        {member.display_name || 'بدون اسم'}
                      </td>
                      <td className="p-4 text-slate-600">
                        <span className="inline-flex items-center gap-2">
                          <Mail size={14} />
                          {member.email || 'غير متاح'}
                        </span>
                      </td>
                      <td className="p-4">
                        {roleName(member.role)}
                      </td>
                      <td className="p-4">
                        {statusName(member.status)}
                      </td>
                      <td className="p-4 text-slate-500">
                        {formatDate(member.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {members.length === 0 && (
                <p className="p-8 text-center text-sm text-slate-500">
                  لا يوجد أعضاء مسجلون لهذا المتجر.
                </p>
              )}
            </div>
          </section>

          <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
            <h2 className="font-extrabold text-amber-900">
              وضع الإدارة الحالي
            </h2>
            <p className="mt-2 text-sm leading-7 text-amber-800">
              هذه الصفحة مخصصة للمراجعة والعرض فقط في هذه المرحلة.
              تعديل بيانات المتجر أو إيقافه أو إعادة تفعيله لم يتم
              تفعيله بعد، حتى نختبر تأثير هذه الإجراءات على دخول
              المتجر وصلاحيات أعضائه.
            </p>
          </section>
        </>
      )}
    </main>
  )
}
