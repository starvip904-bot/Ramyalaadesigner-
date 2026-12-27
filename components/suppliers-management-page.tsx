
'use client'

import { useMemo, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  archiveSupplier,
  createSupplierWithPinResult,
  updateSupplier,
} from '@/app/actions/phase1'
import { verifyStorePinAction } from '@/app/actions/store-section-pin'

type Supplier = {
  id: string
  name: string
  phone: string | null
  address: string | null
  notes: string | null
  category?: string | null
  balance?: number | null
  status?: string | null
  created_at?: string
}

type SupplierFilter = 'all' | 'active' | 'inactive'

type SupplierInput = {
  name: string
  phone: string
  address: string
  notes: string
}

type PendingSupplierAction =
  | {
      type: 'create'
      input: SupplierInput
    }
  | {
      type: 'update'
      id: string
      input: SupplierInput
    }
  | {
      type: 'archive'
      supplier: Supplier
    }

function SupplierStat({
  title,
  value,
  description,
}: {
  title: string
  value: number
  description: string
}) {
  return (
    <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-4 shadow-[var(--shadow-card)]">
      <p className="text-sm font-semibold text-[var(--muted)]">
        {title}
      </p>
      <p className="mt-2 text-2xl font-extrabold text-[var(--foreground)]">
        {value.toLocaleString('ar-EG')}
      </p>
      <p className="mt-1 text-xs text-[var(--muted)]">
        {description}
      </p>
    </div>
  )
}

export default function SuppliersManagementPage({
  storeId,
  initialSuppliers,
}: {
  storeId: string
  initialSuppliers: Supplier[]
}) {
  const router = useRouter()

  const [rows, setRows] = useState(initialSuppliers)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<SupplierFilter>('active')
  const [editing, setEditing] = useState<Supplier | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [showInventoryPin, setShowInventoryPin] = useState(false)
  const [inventoryPin, setInventoryPin] = useState('')
  const [pendingAction, setPendingAction] =
    useState<PendingSupplierAction | null>(null)

  const activeCount = rows.filter(
    (supplier) => supplier.status === 'active'
  ).length

  const inactiveCount = rows.filter(
    (supplier) => supplier.status === 'inactive'
  ).length

  const filteredSuppliers = useMemo(() => {
    const query = search.trim().toLowerCase()

    return rows.filter((supplier) => {
      const matchesFilter =
        filter === 'all' ||
        (filter === 'active' && supplier.status === 'active') ||
        (filter === 'inactive' && supplier.status === 'inactive')

      const searchable = [
        supplier.name,
        supplier.phone ?? '',
        supplier.address ?? '',
        supplier.category ?? '',
      ]
        .join(' ')
        .toLowerCase()

      return matchesFilter && (!query || searchable.includes(query))
    })
  }, [rows, search, filter])

  function openCreateForm() {
    setError('')
    setSuccess('')
    setShowInventoryPin(false)
    setPendingAction(null)
    setEditing({
      id: '',
      name: '',
      phone: '',
      address: '',
      notes: '',
      category: '',
      status: 'active',
    })
  }

  function openEditForm(supplier: Supplier) {
    setError('')
    setSuccess('')
    setShowInventoryPin(false)
    setPendingAction(null)
    setEditing({ ...supplier })
  }

  async function executeSupplierAction(
    action: PendingSupplierAction,
    allowWhileBusy = false
  ) {
    if (busy && !allowWhileBusy) return

    setBusy(true)
    setError('')
    setSuccess('')

    try {
      if (action.type === 'create') {
        const result = await createSupplierWithPinResult({
          storeId,
          ...action.input,
        })

        if (!result.ok) {
          if (result.code === 'PIN_REQUIRED') {
            setPendingAction(action)
            setShowInventoryPin(true)
            setInventoryPin('')
            setError('')
            return
          }

          setError(result.message || 'تعذر إضافة المورد.')
          return
        }

        setRows((current) => [
          {
            id: result.id,
            ...action.input,
            category: null,
            balance: 0,
            status: 'active',
          },
          ...current,
        ])

        setSuccess('تم إضافة المورد بنجاح')
        setEditing(null)
      } else if (action.type === 'update') {
        await updateSupplier({
          id: action.id,
          ...action.input,
        })

        setRows((current) =>
          current.map((supplier) =>
            supplier.id === action.id
              ? { ...supplier, ...action.input }
              : supplier
          )
        )

        setSuccess('تم تحديث بيانات المورد بنجاح')
        setEditing(null)
      } else {
        await archiveSupplier(action.supplier.id)

        setRows((current) =>
          current.map((row) =>
            row.id === action.supplier.id
              ? { ...row, status: 'inactive' }
              : row
          )
        )

        setSuccess('تمت أرشفة المورد مع الاحتفاظ بسجلاته')
      }

      setPendingAction(null)
      setShowInventoryPin(false)
      setInventoryPin('')
      router.refresh()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر تنفيذ العملية. حاول مرة أخرى.'
      )
    } finally {
      setBusy(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (busy || !editing) return

    const form = new FormData(event.currentTarget)

    const input: SupplierInput = {
      name: String(form.get('name') ?? '').trim(),
      phone: String(form.get('phone') ?? '').trim(),
      address: String(form.get('address') ?? '').trim(),
      notes: String(form.get('notes') ?? '').trim(),
    }

    if (!input.name) {
      setError('اسم المورد مطلوب')
      return
    }

    const action: PendingSupplierAction = editing.id
      ? {
          type: 'update',
          id: editing.id,
          input,
        }
      : {
          type: 'create',
          input,
        }

    await executeSupplierAction(action)
  }

  async function handleInventoryPinSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault()

    if (busy || !pendingAction) return

    if (!/^\d{4,8}$/.test(inventoryPin)) {
      setError('أدخل PIN المخزون المكوّن من 4 إلى 8 أرقام.')
      return
    }

    setBusy(true)
    setError('')

    try {
      const result = await verifyStorePinAction(
        inventoryPin,
        'inventory'
      )

      if (!result.success) {
        setError(result.message || 'رمز PIN غير صحيح.')
        setInventoryPin('')
        return
      }

      const actionToRetry = pendingAction

      setInventoryPin('')
      setShowInventoryPin(false)
      setPendingAction(null)

      await executeSupplierAction(actionToRetry, true)
    } catch {
      setError('تعذر التحقق من PIN المخزون. حاول مرة أخرى.')
      setInventoryPin('')
    } finally {
      setBusy(false)
    }
  }

  async function handleArchive(supplier: Supplier) {
    if (busy || supplier.status !== 'active') return

    const confirmed = window.confirm(
      `هل تريد أرشفة المورد "${supplier.name}"؟ لن يتم حذف فواتيره أو سجلاته السابقة.`
    )

    if (!confirmed) return

    await executeSupplierAction({
      type: 'archive',
      supplier,
    })
  }

  function closeInventoryPinPrompt() {
    if (busy) return

    setShowInventoryPin(false)
    setInventoryPin('')
    setPendingAction(null)
    setError('')
  }

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5 shadow-[var(--shadow-card)]">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-extrabold text-[var(--foreground)]">
              إدارة الموردين
            </h2>
            <p className="mt-1 text-sm text-[var(--muted)]">
              إدارة بيانات الموردين ومتابعة فواتير التوريد وكشوف الحساب.
            </p>
          </div>

          <button
            type="button"
            onClick={openCreateForm}
            className="rounded-xl bg-[var(--brand)] px-5 py-3 text-sm font-bold text-white transition hover:opacity-90"
          >
            + إضافة مورد جديد
          </button>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        <SupplierStat
          title="إجمالي الموردين"
          value={rows.length}
          description="كل الموردين المسجلين"
        />
        <SupplierStat
          title="الموردون النشطون"
          value={activeCount}
          description="الموردون المتاحون للاستخدام"
        />
        <SupplierStat
          title="الموردون المؤرشفون"
          value={inactiveCount}
          description="سجلات محفوظة للرجوع إليها"
        />
      </section>

      <section className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-4 shadow-[var(--shadow-card)]">
        <div className="grid gap-3 md:grid-cols-[1fr_auto]">
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="ابحث باسم المورد أو الهاتف أو العنوان أو التصنيف"
            aria-label="البحث عن مورد"
            className="w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--foreground)] outline-none focus:border-[var(--brand)]"
          />

          <div className="flex flex-wrap gap-2">
            {([
              ['active', 'النشطون'],
              ['inactive', 'المؤرشفون'],
              ['all', 'الكل'],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setFilter(value)}
                className={`rounded-xl px-4 py-2.5 text-sm font-bold transition ${
                  filter === value
                    ? 'bg-[var(--brand)] text-white'
                    : 'border border-[var(--line)] bg-[var(--surface)] text-[var(--foreground)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-bold text-red-700"
          >
            {error}
          </p>
        )}

        {success && (
          <p
            role="status"
            className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-bold text-emerald-700"
          >
            {success}
          </p>
        )}

        <div className="mt-5 grid gap-3">
          {filteredSuppliers.map((supplier) => {
            const isActive = supplier.status === 'active'

            return (
              <article
                key={supplier.id}
                className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-extrabold text-[var(--foreground)]">
                        {supplier.name}
                      </h3>

                      <span
                        className={`rounded-full px-3 py-1 text-xs font-bold ${
                          isActive
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {isActive ? 'نشط' : 'مؤرشف'}
                      </span>

                      {supplier.category && (
                        <span className="rounded-full bg-[var(--brand-soft)] px-3 py-1 text-xs font-bold text-[var(--brand)]">
                          {supplier.category}
                        </span>
                      )}
                    </div>

                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--muted)]">
                      <span>
                        الهاتف: {supplier.phone || 'غير مسجل'}
                      </span>
                      <span>
                        العنوان: {supplier.address || 'غير مسجل'}
                      </span>
                    </div>

                    {supplier.notes && (
                      <p className="mt-2 rounded-lg bg-[var(--surface-secondary)] p-2 text-sm text-[var(--muted)]">
                        ملاحظات: {supplier.notes}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Link
                      href={`/suppliers/${supplier.id}`}
                      className="rounded-xl border border-[var(--brand)] px-3 py-2.5 text-sm font-bold text-[var(--brand)] transition hover:bg-[var(--brand-soft)]"
                    >
                      كشف الحساب
                    </Link>

                    <button
                      type="button"
                      onClick={() => openEditForm(supplier)}
                      className="rounded-xl border border-[var(--line)] px-3 py-2.5 text-sm font-bold text-[var(--foreground)]"
                    >
                      تعديل
                    </button>

                    {isActive && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleArchive(supplier)}
                        className="rounded-xl border border-red-200 px-3 py-2.5 text-sm font-bold text-red-700 disabled:opacity-50"
                      >
                        أرشفة
                      </button>
                    )}
                  </div>
                </div>
              </article>
            )
          })}

          {!filteredSuppliers.length && (
            <div className="rounded-xl border border-dashed border-[var(--line)] py-12 text-center">
              <p className="font-bold text-[var(--foreground)]">
                لا توجد موردون مطابقون
              </p>
              <p className="mt-2 text-sm text-[var(--muted)]">
                جرّب تغيير البحث أو حالة العرض.
              </p>
            </div>
          )}
        </div>
      </section>

      {editing && (
        <div className="fixed inset-0 z-40 flex items-center justify-center overflow-y-auto bg-black/50 p-4">
          <form
            key={editing.id || 'new-supplier'}
            onSubmit={submit}
            className="my-auto grid w-full max-w-xl gap-4 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5 shadow-2xl"
          >
            <div>
              <h3 className="text-xl font-extrabold text-[var(--foreground)]">
                {editing.id ? 'تعديل بيانات المورد' : 'إضافة مورد جديد'}
              </h3>
              <p className="mt-1 text-sm text-[var(--muted)]">
                بيانات المورد خاصة بالمتجر الحالي.
              </p>
            </div>

            <label className="grid gap-2 text-sm font-bold text-[var(--foreground)]">
              اسم المورد *
              <input
                required
                name="name"
                defaultValue={editing.name}
                placeholder="اسم المورد أو الشركة"
                className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-3 font-normal outline-none focus:border-[var(--brand)]"
              />
            </label>

            <label className="grid gap-2 text-sm font-bold text-[var(--foreground)]">
              رقم الهاتف
              <input
                name="phone"
                defaultValue={editing.phone ?? ''}
                placeholder="رقم الهاتف"
                inputMode="tel"
                className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-3 font-normal outline-none focus:border-[var(--brand)]"
              />
            </label>

            <label className="grid gap-2 text-sm font-bold text-[var(--foreground)]">
              العنوان
              <input
                name="address"
                defaultValue={editing.address ?? ''}
                placeholder="عنوان المورد"
                className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-3 font-normal outline-none focus:border-[var(--brand)]"
              />
            </label>

            <label className="grid gap-2 text-sm font-bold text-[var(--foreground)]">
              ملاحظات
              <textarea
                name="notes"
                rows={3}
                defaultValue={editing.notes ?? ''}
                placeholder="أي تفاصيل إضافية عن المورد"
                className="resize-y rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-3 font-normal outline-none focus:border-[var(--brand)]"
              />
            </label>

            <p className="text-xs leading-6 text-[var(--muted)]">
              التصنيف المعروض في القائمة يُقرأ من بيانات المورد الحالية.
              تعديل التصنيف يحتاج دعمًا إضافيًا في واجهة قاعدة البيانات،
              لذلك لم نضف حقلًا لا يتم حفظه فعليًا.
            </p>

            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-[var(--brand)] px-5 py-3 font-bold text-white disabled:opacity-50"
              >
                {busy ? 'جارٍ الحفظ...' : 'حفظ البيانات'}
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setEditing(null)
                  setError('')
                  setShowInventoryPin(false)
                  setPendingAction(null)
                }}
                className="rounded-xl border border-[var(--line)] px-5 py-3 font-bold text-[var(--foreground)] disabled:opacity-50"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {showInventoryPin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleInventoryPinSubmit}
            className="w-full max-w-md space-y-5 rounded-3xl border border-[var(--line)] bg-[var(--card)] p-6 shadow-2xl"
            dir="rtl"
          >
            <div className="text-center">
              <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-[var(--brand-soft)] text-[var(--brand)]">
                <span className="text-2xl">🔒</span>
              </div>
              <h3 className="mt-4 text-xl font-extrabold text-[var(--foreground)]">
                تأكيد PIN المخزون
              </h3>
              <p className="mt-2 text-sm leading-7 text-[var(--muted)]">
                هذه العملية تحتاج رمز حماية المخزون. أدخل الرمز لاستكمال العملية دون فقدان البيانات التي أدخلتها.
              </p>
            </div>

            <label className="block">
              <span className="mb-2 block text-sm font-bold text-[var(--foreground)]">
                PIN المخزون
              </span>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={8}
                autoFocus
                value={inventoryPin}
                onChange={(event) => {
                  setInventoryPin(
                    event.target.value.replace(/\D/g, '').slice(0, 8)
                  )
                  setError('')
                }}
                placeholder="أدخل PIN المخزون"
                disabled={busy}
                className="w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-4 text-center text-xl font-bold tracking-[0.5em] text-[var(--foreground)] outline-none focus:border-[var(--brand)] disabled:opacity-60"
              />
            </label>

            {error && (
              <p
                role="alert"
                className="rounded-xl bg-red-50 px-3 py-3 text-center text-sm font-bold text-red-700"
              >
                {error}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={busy || inventoryPin.length < 4}
                className="flex-1 rounded-xl bg-[var(--brand)] px-5 py-3 font-bold text-white disabled:opacity-50"
              >
                {busy ? 'جارٍ التحقق...' : 'تحقق واستكمل العملية'}
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={closeInventoryPinPrompt}
                className="rounded-xl border border-[var(--line)] px-5 py-3 font-bold text-[var(--foreground)] disabled:opacity-50"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
