'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  GitBranch,
  Mail,
  Phone,
  ShieldAlert,
  Users,
} from 'lucide-react'

import {
  setPlatformStoreStatusAction,
  type PlatformStoreDetails,
} from '@/app/actions/platform-stores'

type Props = {
  initialData: PlatformStoreDetails
}

function formatDate(value: string | null) {
  if (!value) return 'غير محدد'

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return 'غير محدد'

  return date.toLocaleDateString('ar-EG', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

function statusLabel(status: string | null) {
  if (status === 'active') return 'نشط'
  if (status === 'inactive') return 'متوقف'
  if (status === 'pending_payment') return 'بانتظار الدفع'
  if (status === 'expired') return 'منتهي'
  if (!status) return 'غير محدد'

  return status
}

function StatusBadge({
  status,
}: {
  status: string | null
}) {
  const active = status === 'active'

  return (
    <span
      className={`inline-flex rounded-full px-3 py-1.5 text-xs font-extrabold ${
        active
          ? 'bg-emerald-50 text-emerald-700'
          : 'bg-slate-100 text-slate-600'
      }`}
    >
      {statusLabel(status)}
    </span>
  )
}

export default function PlatformStoreDetailsView({
  initialData,
}: Props) {
  const router = useRouter()

  const [data, setData] = useState(initialData)
  const [reason, setReason] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [isPending, startTransition] = useTransition()

  const store = data.store
  const isActive = store.status === 'active'
  const nextStatus = isActive ? 'inactive' : 'active'

  function changeStoreStatus() {
    setErrorMessage('')
    setSuccessMessage('')

    const cleanReason = reason.trim()

    if (cleanReason.length < 5) {
      setErrorMessage('اكتب سببًا واضحًا لا يقل عن 5 أحرف.')
      return
    }

    if (cleanReason.length > 500) {
      setErrorMessage('السبب يجب ألا يزيد عن 500 حرف.')
      return
    }

    const confirmation = window.confirm(
      isActive
        ? 'هل أنت متأكد من إيقاف هذا المتجر؟ لن يتم حذف أي بيانات.'
        : 'هل أنت متأكد من إعادة تفعيل هذا المتجر؟'
    )

    if (!confirmation) return

    startTransition(async () => {
      try {
        const result = await setPlatformStoreStatusAction({
          storeId: store.id,
          status: nextStatus,
          reason: cleanReason,
        })

        setData((current) => ({
          ...current,
          store: {
            ...current.store,
            status: result.status,
            updated_at: new Date().toISOString(),
          },
        }))

        setReason('')
        setSuccessMessage(result.message)
        router.refresh()
      } catch (error) {
        setErrorMessage(
          error instanceof Error
            ? error.message
            : 'حدث خطأ أثناء تحديث حالة المتجر.'
        )
      }
    })
  }

  return (
    <div className="space-y-6">
      <header className="rounded-[28px] bg-gradient-to-l from-[#102A43] via-[#173D59] to-[#159B9B] p-6 text-white shadow-lg md:p-8">
        <Link
          href="/platform"
          className="mb-6 inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-sm font-bold transition hover:bg-white/20"
        >
          <ArrowRight size={17} />
          العودة إلى لوحة المنصة
        </Link>

        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-[#B8F0E8]">
              <Building2 size={19} />
              إدارة المتجر
            </div>

            <h1 className="mt-3 text-3xl font-black md:text-4xl">
              {store.name}
            </h1>

            <p className="mt-3 text-sm text-white/75">
              تفاصيل الحساب والفروع والأعضاء وحالة التشغيل.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={store.status} />

            <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-bold">
              الخطة: {store.plan_code || 'غير محددة'}
            </span>
          </div>
        </div>
      </header>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-700"
        >
          {errorMessage}
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-bold text-emerald-700"
        >
          <CheckCircle2 size={19} />
          {successMessage}
        </div>
      )}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: 'الفروع',
            value: data.counts.branches,
            icon: GitBranch,
          },
          {
            label: 'الأعضاء',
            value: data.counts.members,
            icon: Users,
          },
          {
            label: 'حالة المتجر',
            value: statusLabel(store.status),
            icon: ShieldAlert,
          },
          {
            label: 'الخطة الحالية',
            value: store.plan_code || 'غير محددة',
            icon: CheckCircle2,
          },
        ].map(({ label, value, icon: Icon }) => (
          <article
            key={label}
            className="rounded-2xl border border-[#E1EAED] bg-white p-5 shadow-sm"
          >
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-semibold text-slate-500">
                {label}
              </p>

              <span className="flex size-11 items-center justify-center rounded-xl bg-[#E7F7F5] text-[#159B9B]">
                <Icon size={21} />
              </span>
            </div>

            <p className="mt-4 text-2xl font-black">
              {value}
            </p>
          </article>
        ))}
      </section>

      <section className="grid gap-5 xl:grid-cols-2">
        <article className="rounded-[24px] border border-[#E1EAED] bg-white p-5 shadow-sm md:p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-xl bg-[#E7F7F5] text-[#159B9B]">
              <Building2 size={22} />
            </span>

            <div>
              <h2 className="text-lg font-black">
                بيانات المتجر
              </h2>
              <p className="text-xs text-slate-500">
                المعلومات الأساسية للحساب
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <InfoRow label="اسم المتجر" value={store.name} />

            <InfoRow
              label="رقم الهاتف"
              value={store.phone || 'غير مسجل'}
              icon={<Phone size={16} />}
            />

            <InfoRow
              label="تاريخ الإنشاء"
              value={formatDate(store.created_at)}
              icon={<CalendarDays size={16} />}
            />

            <InfoRow
              label="آخر تحديث"
              value={formatDate(store.updated_at)}
              icon={<CalendarDays size={16} />}
            />
          </div>
        </article>

        <article className="rounded-[24px] border border-[#E1EAED] bg-white p-5 shadow-sm md:p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-xl bg-[#E7F7F5] text-[#159B9B]">
              <CheckCircle2 size={22} />
            </span>

            <div>
              <h2 className="text-lg font-black">
                الاشتراك والخطة
              </h2>
              <p className="text-xs text-slate-500">
                تواريخ وحالة الاشتراك
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <InfoRow
              label="الخطة"
              value={store.plan_code || 'غير محددة'}
            />

            <InfoRow
              label="حالة الاشتراك"
              value={statusLabel(store.subscription_status)}
            />

            <InfoRow
              label="بداية الاشتراك"
              value={formatDate(store.subscription_started_at)}
            />

            <InfoRow
              label="نهاية الاشتراك"
              value={formatDate(store.subscription_ends_at)}
            />

            <InfoRow
              label="نهاية الفترة الانتقالية"
              value={formatDate(store.free_transition_ends_at)}
            />
          </div>
        </article>
      </section>

      <section className="rounded-[24px] border border-[#E1EAED] bg-white p-5 shadow-sm md:p-6">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-xl bg-[#E7F7F5] text-[#159B9B]">
            <GitBranch size={22} />
          </span>

          <div>
            <h2 className="text-lg font-black">
              فروع المتجر
            </h2>
            <p className="text-xs text-slate-500">
              الفروع المسجلة داخل هذا المتجر
            </p>
          </div>
        </div>

        {data.branches.length ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {data.branches.map((branch) => (
              <div
                key={branch.id}
                className="rounded-2xl border border-slate-100 bg-[#F8FAFB] p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <h3 className="font-extrabold">
                    {branch.name}
                  </h3>

                  <StatusBadge status={branch.status} />
                </div>

                <p className="mt-2 text-sm text-slate-500">
                  {branch.address || 'لا يوجد عنوان مسجل'}
                </p>

                <p className="mt-3 text-xs text-slate-400">
                  تاريخ الإنشاء: {formatDate(branch.created_at)}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState message="لا توجد فروع مسجلة لهذا المتجر." />
        )}
      </section>

      <section className="rounded-[24px] border border-[#E1EAED] bg-white p-5 shadow-sm md:p-6">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-xl bg-[#E7F7F5] text-[#159B9B]">
            <Users size={22} />
          </span>

          <div>
            <h2 className="text-lg font-black">
              أعضاء المتجر
            </h2>
            <p className="text-xs text-slate-500">
              حسابات المستخدمين والأدوار المسجلة
            </p>
          </div>
        </div>

        {data.members.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[650px] text-right text-sm">
              <thead className="bg-[#F7FAFA] text-slate-500">
                <tr>
                  <th className="p-4">الاسم</th>
                  <th className="p-4">البريد الإلكتروني</th>
                  <th className="p-4">الدور</th>
                  <th className="p-4">الحالة</th>
                  <th className="p-4">تاريخ الانضمام</th>
                </tr>
              </thead>

              <tbody>
                {data.members.map((member) => (
                  <tr
                    key={member.id}
                    className="border-t border-slate-100"
                  >
                    <td className="p-4 font-bold">
                      {member.display_name || 'بدون اسم'}
                    </td>

                    <td className="p-4 text-slate-500">
                      <span className="inline-flex items-center gap-2">
                        <Mail size={15} />
                        {member.email || 'غير متاح'}
                      </span>
                    </td>

                    <td className="p-4">
                      {member.role}
                    </td>

                    <td className="p-4">
                      <StatusBadge status={member.status} />
                    </td>

                    <td className="p-4 text-slate-500">
                      {formatDate(member.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState message="لا يوجد أعضاء مسجلون لهذا المتجر." />
        )}
      </section>

      <section className="rounded-[24px] border border-red-100 bg-white p-5 shadow-sm md:p-6">
        <div className="flex items-start gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
            <ShieldAlert size={22} />
          </span>

          <div>
            <h2 className="text-lg font-black text-red-700">
              التحكم في حالة المتجر
            </h2>

            <p className="mt-1 text-sm leading-6 text-slate-500">
              يمكنك إيقاف المتجر أو إعادة تفعيله. هذا الإجراء لا يحذف
              بيانات المتجر أو فروعه أو أعضائه، ويتم تسجيله في سجل
              عمليات المنصة.
            </p>
          </div>
        </div>

        <div className="mt-5">
          <label
            htmlFor="store-status-reason"
            className="mb-2 block text-sm font-bold"
          >
            سبب تغيير الحالة
          </label>

          <textarea
            id="store-status-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={500}
            rows={3}
            placeholder="اكتب سبب التفعيل أو الإيقاف..."
            className="w-full rounded-xl border border-slate-200 bg-[#FAFCFC] p-3 text-sm outline-none transition focus:border-[#159B9B] focus:ring-2 focus:ring-[#159B9B]/10"
          />

          <p className="mt-1 text-xs text-slate-400">
            من 5 إلى 500 حرف. سيتم حفظ السبب في سجل عمليات المنصة.
          </p>
        </div>

        <button
          type="button"
          disabled={isPending}
          onClick={changeStoreStatus}
          className={`mt-4 rounded-xl px-5 py-3 text-sm font-extrabold text-white transition disabled:cursor-not-allowed disabled:opacity-50 ${
            isActive
              ? 'bg-red-600 hover:bg-red-700'
              : 'bg-[#159B9B] hover:bg-[#117F80]'
          }`}
        >
          {isPending
            ? 'جارٍ تنفيذ العملية...'
            : isActive
              ? 'إيقاف المتجر'
              : 'إعادة تفعيل المتجر'}
        </button>
      </section>
    </div>
  )
}

function InfoRow({
  label,
  value,
  icon,
}: {
  label: string
  value: string
  icon?: React.ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3 last:border-0">
      <span className="text-sm text-slate-500">
        {label}
      </span>

      <span className="inline-flex items-center gap-2 text-left text-sm font-bold">
        {icon}
        {value}
      </span>
    </div>
  )
}

function EmptyState({
  message,
}: {
  message: string
}) {
  return (
    <p className="rounded-xl bg-[#F7FAFA] p-6 text-center text-sm text-slate-500">
      {message}
    </p>
  )
}