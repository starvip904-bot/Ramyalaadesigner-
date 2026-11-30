
import Link from 'next/link'
import {
  ArrowLeft,
  Mail,
  Users,
  Building2,
  CalendarDays,
} from 'lucide-react'
import { requirePlatformOwner } from '@/lib/tenant-context'

type Subscriber = {
  store_id: string
  store_name: string
  user_id: string
  email: string | null
  display_name: string
  member_role: string
  member_status: string
  joined_at: string
  last_sign_in_at: string | null
}

function formatDate(value: string | null) {
  if (!value) return 'لم يسجل دخولًا بعد'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return 'غير متاح'

  return date.toLocaleDateString('ar-EG', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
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

function statusName(value: string) {
  const labels: Record<string, string> = {
    active: 'نشط',
    inactive: 'غير نشط',
    invited: 'مدعو',
  }

  return labels[value] || value
}

export default async function PlatformSubscribersPage() {
  const { supabase } = await requirePlatformOwner()

  const { data, error } = await supabase.rpc(
    'dokkan_platform_subscribers'
  )

  const subscribers = (data ?? []) as Subscriber[]

  const owners = subscribers.filter(
    (subscriber) => subscriber.member_role === 'owner'
  )

  return (
    <main className="space-y-6">
      <header className="rounded-3xl bg-slate-950 p-6 text-white shadow-lg md:p-8">
        <p className="text-sm font-bold text-blue-300">
          DOKKAN PLATFORM
        </p>
        <h1 className="mt-3 text-2xl font-extrabold md:text-3xl">
          إدارة المشتركين
        </h1>
        <p className="mt-3 text-sm leading-7 text-slate-300">
          دليل حسابات المستخدمين المرتبطين بمتاجر دكان، مع
          توضيح دور كل مستخدم والمتجر التابع له.
        </p>
      </header>

      {error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm leading-7 text-rose-700">
          تعذر تحميل قائمة المشتركين. لم يتم إجراء أي تغيير
          على الحسابات.
        </div>
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-slate-500">
                  إجمالي الحسابات المرتبطة
                </span>
                <Users size={21} className="text-blue-600" />
              </div>
              <p className="mt-3 text-3xl font-extrabold">
                {subscribers.length.toLocaleString('ar-EG')}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-slate-500">
                  مالكو المتاجر
                </span>
                <Building2 size={21} className="text-blue-600" />
              </div>
              <p className="mt-3 text-3xl font-extrabold">
                {owners.length.toLocaleString('ar-EG')}
              </p>
            </div>
          </section>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-100 p-5">
              <h2 className="text-lg font-extrabold">
                حسابات المشتركين
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                تعرض الصفحة حتى 500 حساب حسب أحدث تاريخ ارتباط.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[950px] text-right text-sm">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="p-4 font-bold">اسم المستخدم</th>
                    <th className="p-4 font-bold">البريد الإلكتروني</th>
                    <th className="p-4 font-bold">المتجر</th>
                    <th className="p-4 font-bold">الدور</th>
                    <th className="p-4 font-bold">الحالة</th>
                    <th className="p-4 font-bold">آخر دخول</th>
                    <th className="p-4 font-bold">التفاصيل</th>
                  </tr>
                </thead>

                <tbody>
                  {subscribers.map((subscriber) => (
                    <tr
                      key={`${subscriber.store_id}-${subscriber.user_id}`}
                      className="border-t border-slate-100 hover:bg-slate-50"
                    >
                      <td className="p-4 font-bold">
                        {subscriber.display_name || 'بدون اسم'}
                      </td>

                      <td className="p-4 text-slate-600">
                        <span className="inline-flex items-center gap-2">
                          <Mail size={14} />
                          {subscriber.email || 'غير متاح'}
                        </span>
                      </td>

                      <td className="p-4 font-bold">
                        {subscriber.store_name}
                      </td>

                      <td className="p-4">
                        {roleName(subscriber.member_role)}
                      </td>

                      <td className="p-4">
                        {statusName(subscriber.member_status)}
                      </td>

                      <td className="p-4 text-slate-500">
                        <span className="inline-flex items-center gap-2">
                          <CalendarDays size={14} />
                          {formatDate(subscriber.last_sign_in_at)}
                        </span>
                      </td>

                      <td className="p-4">
                        <Link
                          href={`/platform/stores/${subscriber.store_id}`}
                          className="inline-flex items-center gap-2 rounded-xl bg-slate-950 px-3 py-2 text-xs font-bold text-white transition hover:bg-blue-700"
                        >
                          المتجر
                          <ArrowLeft size={14} />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {subscribers.length === 0 && (
                <div className="p-10 text-center">
                  <Users
                    size={32}
                    className="mx-auto text-slate-300"
                  />
                  <p className="mt-3 font-bold text-slate-600">
                    لا توجد حسابات مرتبطة بمتاجر حتى الآن.
                  </p>
                </div>
              )}
            </div>
          </section>
        </>
      )}
    </main>
  )
}
