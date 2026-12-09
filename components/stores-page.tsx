
'use client'

import { useMemo, useState, useTransition, type FormEvent, type ReactNode } from 'react'
import {
  Building2,
  CheckCircle2,
  Edit3,
  GitBranch,
  MapPin,
  PauseCircle,
  Plus,
  Power,
  Search,
  Store,
  X,
} from 'lucide-react'

import {
  createBranchAction,
  setBranchStatusAction,
  updateBranchAction,
} from '@/app/actions/stores'

type Branch = {
  id: string
  name: string
  address: string | null
  status: 'active' | 'inactive'
}

type StoreRecord = {
  id: string
  name: string
  phone: string | null
  status: 'active' | 'inactive'
  plan_code: string | null
  subscription_status: string | null
  dokkan_branches: Branch[]
}

type StatusFilter = 'all' | 'active' | 'inactive'

function Field({
  label,
  value,
  onChange,
  required = false,
  placeholder,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  required?: boolean
  placeholder?: string
}) {
  return (
    <label className="flex min-w-0 flex-col gap-2">
      <span className="dokkan-label">{label}</span>

      <input
        type="text"
        required={required}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="dokkan-input"
      />
    </label>
  )
}

function StatCard({
  label,
  value,
  icon,
  tone = 'brand',
}: {
  label: string
  value: number
  icon: ReactNode
  tone?: 'brand' | 'success' | 'warning'
}) {
  const toneClass = {
    brand: 'bg-[var(--brand-soft)] text-[var(--brand)]',
    success: 'bg-[var(--success-soft)] text-[var(--success)]',
    warning: 'bg-[var(--warning-soft)] text-[var(--warning)]',
  }[tone]

  return (
    <div className="dokkan-card flex min-w-0 items-center gap-3 p-4">
      <div
        className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${toneClass}`}
      >
        {icon}
      </div>

      <div className="min-w-0">
        <p className="text-xs font-semibold text-[var(--muted)]">
          {label}
        </p>

        <p className="mt-1 text-2xl font-extrabold tabular-nums text-[var(--foreground)]">
          {value}
        </p>
      </div>
    </div>
  )
}

export default function StoresPage({
  initialStores,
}: {
  initialStores: StoreRecord[]
}) {
  // كل حساب يدير متجرًا واحدًا، والتوسع يتم عن طريق الفروع.
  const store = initialStores[0] ?? null

  const [branches, setBranches] = useState<Branch[]>(
    store?.dokkan_branches ?? []
  )

  const [editingBranch, setEditingBranch] = useState<Branch | null>(null)
  const [showBranchForm, setShowBranchForm] = useState(false)

  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] =
    useState<StatusFilter>('all')

  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [busy, startTransition] = useTransition()

  const isFreePlan =
    store?.plan_code === 'free' &&
    store?.subscription_status === 'active'

  const activeCount = branches.filter(
    (branch) => branch.status === 'active'
  ).length

  const inactiveCount = branches.length - activeCount

  const branchLimitReached = Boolean(
    isFreePlan && branches.length >= 1
  )

  const filteredBranches = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()

    return branches.filter((branch) => {
      const matchesQuery =
        !normalizedQuery ||
        branch.name.toLowerCase().includes(normalizedQuery) ||
        (branch.address || '').toLowerCase().includes(normalizedQuery)

      const matchesStatus =
        statusFilter === 'all' ||
        branch.status === statusFilter

      return matchesQuery && matchesStatus
    })
  }, [branches, query, statusFilter])

  const openCreate = () => {
    setEditingBranch(null)
    setName('')
    setAddress('')
    setError('')
    setNotice('')
    setShowBranchForm(true)
  }

  const openEdit = (branch: Branch) => {
    setEditingBranch(branch)
    setName(branch.name)
    setAddress(branch.address || '')
    setError('')
    setNotice('')
    setShowBranchForm(true)
  }

  const closeForm = () => {
    if (busy) return

    setShowBranchForm(false)
    setEditingBranch(null)
    setName('')
    setAddress('')
  }

  const submitBranch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (!store) return

    const trimmedName = name.trim()
    const trimmedAddress = address.trim()

    if (!trimmedName) {
      setError('من فضلك أدخل اسم الفرع.')
      return
    }

    if (!editingBranch && branchLimitReached) {
      setError(
        'الخطة المجانية تسمح بفرع واحد فقط. يمكنك مراجعة الخطط والإضافات لإضافة فروع أخرى.'
      )
      return
    }

    setError('')
    setNotice('')

    startTransition(async () => {
      try {
        if (editingBranch) {
          await updateBranchAction({
            id: editingBranch.id,
            name: trimmedName,
            address: trimmedAddress,
          })

          setBranches((current) =>
            current.map((branch) =>
              branch.id === editingBranch.id
                ? {
                    ...branch,
                    name: trimmedName,
                    address: trimmedAddress || null,
                  }
                : branch
            )
          )

          setNotice('تم تحديث بيانات الفرع بنجاح.')
        } else {
          await createBranchAction({
            storeId: store.id,
            name: trimmedName,
            address: trimmedAddress,
          })

          // إعادة تحميل البيانات للحصول على الفرع الجديد من قاعدة البيانات.
          window.location.reload()
          return
        }

        setShowBranchForm(false)
        setEditingBranch(null)
        setName('')
        setAddress('')
      } catch (err) {
        const message = err instanceof Error ? err.message : ''

        if (
          message.includes('FREE_PLAN_BRANCH_LIMIT_REACHED') ||
          message.includes('الخطة المجانية')
        ) {
          setError(
            'الخطة المجانية تسمح بفرع واحد فقط. يمكنك مراجعة الخطط والإضافات لإضافة فروع أخرى.'
          )
        } else {
          setError(
            message || 'تعذر حفظ بيانات الفرع. حاول مرة أخرى.'
          )
        }
      }
    })
  }

  const toggleBranchStatus = (branch: Branch) => {
    const nextStatus =
      branch.status === 'active' ? 'inactive' : 'active'

    setError('')
    setNotice('')

    startTransition(async () => {
      try {
        await setBranchStatusAction(branch.id, nextStatus)

        setBranches((current) =>
          current.map((item) =>
            item.id === branch.id
              ? { ...item, status: nextStatus }
              : item
          )
        )

        setNotice(
          nextStatus === 'active'
            ? 'تم تفعيل الفرع بنجاح.'
            : 'تم إيقاف الفرع بنجاح.'
        )
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'تعذر تغيير حالة الفرع.'
        )
      }
    })
  }

  if (!store) {
    return (
      <section dir="rtl" className="space-y-5">
        <div>
          <p className="text-sm font-bold text-[var(--brand)]">
            إدارة النشاط التجاري
          </p>

          <h2 className="mt-1 text-2xl font-extrabold text-[var(--foreground)]">
            المتجر والفروع
          </h2>

          <p className="mt-1 text-sm text-[var(--muted)]">
            إدارة بيانات متجرك وفروع التشغيل من مكان واحد.
          </p>
        </div>

        <div className="dokkan-card flex flex-col items-center gap-3 p-8 text-center">
          <div className="flex size-14 items-center justify-center rounded-2xl bg-[var(--brand-soft)] text-[var(--brand)]">
            <Store size={27} />
          </div>

          <h3 className="font-extrabold text-[var(--foreground)]">
            لا توجد بيانات متجر متاحة
          </h3>

          <p className="max-w-md text-sm leading-7 text-[var(--muted)]">
            لم نتمكن من تحميل بيانات المتجر المرتبط بحسابك.
            حدّث الصفحة، وإذا استمرت المشكلة تواصل مع الدعم.
          </p>
        </div>
      </section>
    )
  }

  return (
    <section dir="rtl" className="space-y-6">

      {/* عنوان القسم */}
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-2 text-sm font-bold text-[var(--brand)]">
            <Building2 size={17} />
            <span>إدارة النشاط التجاري</span>
          </div>

          <h2 className="text-2xl font-extrabold text-[var(--foreground)] sm:text-3xl">
            المتجر والفروع
          </h2>

          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
            أدِر بيانات متجرك وفروعك وحالة التشغيل من لوحة واحدة.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          disabled={busy || branchLimitReached}
          className="dokkan-primary inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-extrabold shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus size={18} />
          إضافة فرع جديد
        </button>
      </div>

      {/* رسائل الحالة */}
      {error && (
        <div
          role="alert"
          className="dokkan-status-danger flex items-start gap-2 p-3 text-sm font-semibold"
        >
          <span className="mt-0.5">!</span>
          <p>{error}</p>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="dokkan-status-success flex items-start gap-2 p-3 text-sm font-semibold"
        >
          <CheckCircle2 size={18} className="shrink-0" />
          <p>{notice}</p>
        </div>
      )}

      {/* بطاقة المتجر الرئيسي */}
      <div className="dokkan-card overflow-hidden">
        <div className="flex flex-col gap-4 border-b border-[var(--line)] bg-[var(--surface-secondary)]/60 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand)]">
              <Store size={23} />
            </div>

            <div className="min-w-0">
              <p className="text-xs font-bold text-[var(--muted)]">
                متجرك الرئيسي
              </p>

              <h3 className="mt-1 truncate text-lg font-extrabold text-[var(--foreground)]">
                {store.name}
              </h3>

              <p className="mt-1 text-xs text-[var(--muted)]">
                {store.phone || 'لم تتم إضافة رقم هاتف للمتجر'}
              </p>
            </div>
          </div>

          <span
            className={
              store.status === 'active'
                ? 'dokkan-status-success inline-flex w-fit items-center gap-2 px-3 py-1.5 text-xs font-bold'
                : 'dokkan-status-danger inline-flex w-fit items-center gap-2 px-3 py-1.5 text-xs font-bold'
            }
          >
            <span className="size-2 rounded-full bg-current" />
            {store.status === 'active' ? 'المتجر نشط' : 'المتجر مؤرشف'}
          </span>
        </div>

        <div className="grid gap-3 p-5 sm:grid-cols-2">
          <div className="dokkan-surface flex items-center gap-3 p-3">
            <div className="flex size-9 items-center justify-center rounded-lg bg-[var(--surface)] text-[var(--brand)]">
              <Building2 size={18} />
            </div>

            <div>
              <p className="text-xs text-[var(--muted)]">
                نظام الإدارة
              </p>

              <p className="mt-1 text-sm font-bold text-[var(--foreground)]">
                متجر واحد متعدد الفروع
              </p>
            </div>
          </div>

          <div className="dokkan-surface flex items-center gap-3 p-3">
            <div className="flex size-9 items-center justify-center rounded-lg bg-[var(--surface)] text-[var(--brand)]">
              <GitBranch size={18} />
            </div>

            <div>
              <p className="text-xs text-[var(--muted)]">
                إجمالي الفروع
              </p>

              <p className="mt-1 text-sm font-bold text-[var(--foreground)]">
                {branches.length} فرع
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* إحصائيات الفروع */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard
          label="إجمالي الفروع"
          value={branches.length}
          icon={<GitBranch size={21} />}
        />

        <StatCard
          label="الفروع النشطة"
          value={activeCount}
          icon={<CheckCircle2 size={21} />}
          tone="success"
        />

        <StatCard
          label="الفروع المتوقفة"
          value={inactiveCount}
          icon={<PauseCircle size={21} />}
          tone="warning"
        />
      </div>

      {/* تنبيه حدود الاشتراك */}
      {branchLimitReached && (
        <div className="dokkan-status-warning flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-extrabold">
              وصلت إلى حد الفروع في خطتك الحالية
            </p>

            <p className="mt-1 text-sm leading-6">
              الخطة المجانية تسمح بفرع واحد.
              راجع صفحة الخطط لمعرفة خيارات التوسع.
            </p>
          </div>

          <span className="w-fit rounded-lg border border-current/20 px-3 py-2 text-xs font-bold">
            حد الخطة: فرع واحد
          </span>
        </div>
      )}

      {/* قائمة الفروع */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3 className="text-lg font-extrabold text-[var(--foreground)]">
              فروع المتجر
            </h3>

            <p className="mt-1 text-sm text-[var(--muted)]">
              تابع بيانات كل فرع وحالة تشغيله.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="relative min-w-0 sm:w-64">
              <Search
                size={17}
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"
              />

              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="ابحث باسم الفرع أو العنوان"
                className="dokkan-input pr-10"
              />
            </label>

            <select
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as StatusFilter)
              }
              className="dokkan-input sm:w-36"
              aria-label="تصفية الفروع حسب الحالة"
            >
              <option value="all">كل الحالات</option>
              <option value="active">نشط</option>
              <option value="inactive">متوقف</option>
            </select>
          </div>
        </div>

        {filteredBranches.length > 0 ? (
          <div className="grid gap-3 xl:grid-cols-2">
            {filteredBranches.map((branch) => (
              <article
                key={branch.id}
                className="dokkan-card min-w-0 p-4 transition hover:border-[var(--brand)]/50"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand)]">
                      <GitBranch size={21} />
                    </div>

                    <div className="min-w-0">
                      <h4 className="truncate font-extrabold text-[var(--foreground)]">
                        {branch.name}
                      </h4>

                      <p className="mt-1 flex items-start gap-1.5 text-xs leading-5 text-[var(--muted)]">
                        <MapPin
                          size={14}
                          className="mt-0.5 shrink-0"
                        />

                        <span>
                          {branch.address || 'لم تتم إضافة عنوان للفرع'}
                        </span>
                      </p>
                    </div>
                  </div>

                  <span
                    className={
                      branch.status === 'active'
                        ? 'dokkan-status-success shrink-0 px-2.5 py-1 text-[11px] font-bold'
                        : 'dokkan-status-warning shrink-0 px-2.5 py-1 text-[11px] font-bold'
                    }
                  >
                    {branch.status === 'active' ? 'نشط' : 'متوقف'}
                  </span>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
                  <button
                    type="button"
                    onClick={() => openEdit(branch)}
                    disabled={busy}
                    className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-bold text-[var(--foreground)] transition hover:bg-[var(--surface-hover)] disabled:opacity-50"
                  >
                    <Edit3 size={15} />
                    تعديل البيانات
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleBranchStatus(branch)}
                    disabled={busy}
                    className={
                      branch.status === 'active'
                        ? 'inline-flex min-h-9 items-center gap-2 rounded-lg border border-[var(--warning)]/30 px-3 py-2 text-xs font-bold text-[var(--warning)] transition hover:bg-[var(--warning-soft)] disabled:opacity-50'
                        : 'inline-flex min-h-9 items-center gap-2 rounded-lg border border-[var(--success)]/30 px-3 py-2 text-xs font-bold text-[var(--success)] transition hover:bg-[var(--success-soft)] disabled:opacity-50'
                    }
                  >
                    <Power size={15} />

                    {branch.status === 'active'
                      ? 'إيقاف الفرع'
                      : 'تفعيل الفرع'}
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="dokkan-card flex flex-col items-center p-8 text-center">
            <div className="flex size-12 items-center justify-center rounded-xl bg-[var(--surface-secondary)] text-[var(--muted)]">
              <Search size={22} />
            </div>

            <p className="mt-3 font-bold text-[var(--foreground)]">
              {branches.length
                ? 'لا توجد نتائج مطابقة'
                : 'لم تتم إضافة فروع بعد'}
            </p>

            <p className="mt-1 text-sm text-[var(--muted)]">
              {branches.length
                ? 'جرّب تغيير كلمات البحث أو فلتر الحالة.'
                : 'أضف الفرع الأول لبدء تنظيم عمليات متجرك.'}
            </p>

            {!branches.length && !branchLimitReached && (
              <button
                type="button"
                onClick={openCreate}
                className="dokkan-primary mt-4 inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold"
              >
                <Plus size={17} />
                إضافة أول فرع
              </button>
            )}
          </div>
        )}
      </div>

      {/* نافذة إضافة أو تعديل الفرع */}
      {showBranchForm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--overlay)] p-3 sm:p-5"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeForm()
            }
          }}
        >
          <form
            onSubmit={submitBranch}
            className="w-full max-w-lg rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5 shadow-[var(--shadow-floating)] sm:p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-[var(--brand)]">
                  بيانات الفرع
                </p>

                <h3 className="mt-1 text-xl font-extrabold text-[var(--foreground)]">
                  {editingBranch ? 'تعديل الفرع' : 'إضافة فرع جديد'}
                </h3>

                <p className="mt-1 text-sm text-[var(--muted)]">
                  أدخل اسم الفرع وعنوانه.
                </p>
              </div>

              <button
                type="button"
                onClick={closeForm}
                disabled={busy}
                aria-label="إغلاق النافذة"
                className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] text-[var(--muted)] transition hover:bg-[var(--surface-hover)] disabled:opacity-50"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-5 grid gap-4">
              <Field
                label="اسم الفرع"
                value={name}
                onChange={setName}
                required
                placeholder="مثال: فرع مدينة نصر"
              />

              <Field
                label="عنوان الفرع"
                value={address}
                onChange={setAddress}
                placeholder="المدينة، الشارع، تفاصيل العنوان"
              />
            </div>

            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={closeForm}
                disabled={busy}
                className="min-h-11 rounded-xl border border-[var(--line)] px-5 py-2.5 text-sm font-bold text-[var(--foreground)] transition hover:bg-[var(--surface-hover)] disabled:opacity-50"
              >
                إلغاء
              </button>

              <button
                type="submit"
                disabled={busy || !name.trim()}
                className="dokkan-primary inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-extrabold disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy
                  ? 'جارٍ الحفظ...'
                  : editingBranch
                    ? 'حفظ التعديلات'
                    : 'إضافة الفرع'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  )
}
