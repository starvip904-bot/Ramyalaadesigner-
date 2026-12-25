
'use client'

import { useMemo, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  archiveCustomer,
  createCustomer,
  updateCustomer,
} from '@/app/actions/phase1'

type Customer = {
  id: string
  name: string
  phone: string | null
  address: string | null
  notes: string | null
  total_orders?: number | null
  total_spent?: number | string | null
  net_purchase_total?: number | string | null
  status?: string | null
  created_at?: string | null
}

type CustomerForm = {
  id: string
  name: string
  phone: string
  address: string
  notes: string
}

function formatMoney(value: number | string | null | undefined) {
  return `${Number(value ?? 0).toLocaleString('ar-EG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ج.م`
}

function formatNumber(value: number) {
  return value.toLocaleString('ar-EG')
}

export default function CustomersManagementPage({
  storeId,
  initialCustomers = [],
}: {
  storeId: string
  initialCustomers?: Customer[]
}) {
  const router = useRouter()

  const [customers, setCustomers] = useState<Customer[]>(initialCustomers)
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<CustomerForm | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [showArchived, setShowArchived] = useState(false)

  const activeCustomers = useMemo(
    () => customers.filter((customer) => customer.status !== 'inactive'),
    [customers]
  )

  const visibleCustomers = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase()

    return customers
      .filter((customer) =>
        showArchived
          ? customer.status === 'inactive'
          : customer.status !== 'inactive'
      )
      .filter((customer) => {
        if (!normalizedSearch) return true

        return `${customer.name} ${customer.phone ?? ''} ${customer.address ?? ''}`
          .toLocaleLowerCase()
          .includes(normalizedSearch)
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'))
  }, [customers, search, showArchived])

  const netPurchaseTotal = activeCustomers.reduce(
    (sum, customer) =>
      sum + Number(customer.net_purchase_total ?? 0),
    0
  )

  const totalOrders = activeCustomers.reduce(
    (sum, customer) => sum + Number(customer.total_orders ?? 0),
    0
  )

  function openCreateForm() {
    setError('')
    setSuccess('')
    setEditing({
      id: '',
      name: '',
      phone: '',
      address: '',
      notes: '',
    })
  }

  function openEditForm(customer: Customer) {
    setError('')
    setSuccess('')
    setEditing({
      id: customer.id,
      name: customer.name,
      phone: customer.phone ?? '',
      address: customer.address ?? '',
      notes: customer.notes ?? '',
    })
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (busy || !editing) return

    const form = new FormData(event.currentTarget)

    const input = {
      name: String(form.get('name') ?? '').trim(),
      phone: String(form.get('phone') ?? '').trim(),
      address: String(form.get('address') ?? '').trim(),
      notes: String(form.get('notes') ?? '').trim(),
    }

    if (!input.name) {
      setError('اكتب اسم العميل أولاً.')
      return
    }

    setBusy(true)
    setError('')
    setSuccess('')

    try {
      if (editing.id) {
        await updateCustomer({
          id: editing.id,
          ...input,
        })

        setCustomers((current) =>
          current.map((customer) =>
            customer.id === editing.id
              ? { ...customer, ...input }
              : customer
          )
        )

        setSuccess('تم تحديث بيانات العميل بنجاح.')
      } else {
        const result = await createCustomer({
          storeId,
          ...input,
        })

        if (!result.ok) {
          setError(
            `${result.message} — رقم المتابعة: ${result.diagnosticId}`
          )
          return
        }

        setCustomers((current) => [
          {
            id: result.id,
            ...input,
            total_orders: 0,
            total_spent: 0,
            net_purchase_total: 0,
            status: 'active',
          },
          ...current,
        ])

        setSuccess('تمت إضافة العميل بنجاح.')
      }

      setEditing(null)
      router.refresh()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر حفظ بيانات العميل.'
      )
    } finally {
      setBusy(false)
    }
  }

  async function handleArchive(customer: Customer) {
    if (busy) return

    const confirmed = window.confirm(
      `هل تريد أرشفة العميل "${customer.name}"؟\nلن يتم حذف فواتيره أو سجل تعاملاته.`
    )

    if (!confirmed) return

    setBusy(true)
    setError('')
    setSuccess('')

    try {
      await archiveCustomer(customer.id)

      setCustomers((current) =>
        current.map((item) =>
          item.id === customer.id
            ? { ...item, status: 'inactive' }
            : item
        )
      )

      setSuccess('تمت أرشفة العميل مع الاحتفاظ بسجل تعاملاته.')
      router.refresh()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذرت أرشفة العميل.'
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <main dir="rtl" className="space-y-6">
      <section className="overflow-hidden rounded-3xl border border-[#dcefeb] bg-white shadow-sm">
        <div className="bg-gradient-to-l from-[#123b52] to-[#0f766e] px-5 py-6 text-white md:px-7">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#c8f5ed]">
                <span className="h-2 w-2 rounded-full bg-[#70e1c5]" />
                إدارة علاقات العملاء
              </div>

              <h1 className="text-2xl font-extrabold md:text-3xl">
                العملاء
              </h1>

              <p className="mt-2 max-w-xl text-sm leading-7 text-[#e0f2f1]">
                إدارة بيانات العملاء ومتابعة مشترياتهم وفواتيرهم
                وسجل تعاملاتهم مع المتجر.
              </p>
            </div>

            <button
              type="button"
              onClick={openCreateForm}
              className="rounded-xl bg-white px-5 py-3 text-sm font-extrabold text-[#0f766e] shadow-sm transition hover:bg-[#e8fffa]"
            >
              + إضافة عميل جديد
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-3 md:p-5">
          <SummaryCard
            label="العملاء النشطون"
            value={formatNumber(activeCustomers.length)}
            description="عدد العملاء غير المؤرشفين"
            icon="👥"
          />

          <SummaryCard
            label="عدد الفواتير"
            value={formatNumber(totalOrders)}
            description="إجمالي فواتير العملاء التاريخية"
            icon="🧾"
          />

          <SummaryCard
            label="صافي المشتريات بعد المرتجعات"
            value={formatMoney(netPurchaseTotal)}
            description="قيمة المشتريات بعد خصم المبالغ المستردة فعليًا"
            icon="📊"
          />
        </div>
      </section>

      <section className="rounded-2xl border border-[#e2e8f0] bg-white p-4 shadow-sm md:p-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-[#17364b]">
              سجل العملاء
            </h2>
            <p className="mt-1 text-sm text-[#82919d]">
              بيانات عملاء المتجر الحالي فقط
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setShowArchived((current) => !current)
              setSearch('')
              setError('')
              setSuccess('')
            }}
            className={`rounded-xl border px-4 py-2.5 text-sm font-bold transition ${
              showArchived
                ? 'border-[#0f766e] bg-[#e8f8f4] text-[#0f766e]'
                : 'border-[#dce5e8] text-[#526575] hover:bg-[#f7fafb]'
            }`}
          >
            {showArchived ? 'عرض العملاء النشطين' : 'عرض العملاء المؤرشفين'}
          </button>
        </div>

        <div className="relative mt-5">
          <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-lg text-[#8ba0aa]">
            ⌕
          </span>

          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="ابحث باسم العميل أو رقم الهاتف أو العنوان..."
            aria-label="البحث عن عميل"
            className="w-full rounded-xl border border-[#dce5e8] bg-[#fbfdfd] py-3 pr-11 pl-4 text-sm outline-none transition placeholder:text-[#a2afb6] focus:border-[#0f9b8e] focus:ring-2 focus:ring-[#0f9b8e]/10"
          />
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-bold text-red-700"
          >
            {error}
          </div>
        )}

        {success && (
          <div
            role="status"
            className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-bold text-emerald-700"
          >
            {success}
          </div>
        )}

        <div className="mt-5 flex items-center justify-between text-sm">
          <span className="font-bold text-[#526575]">
            {showArchived ? 'العملاء المؤرشفون' : 'العملاء النشطون'}
          </span>

          <span className="rounded-full bg-[#e9f7f4] px-3 py-1 font-bold text-[#0f766e]">
            {formatNumber(visibleCustomers.length)} عميل
          </span>
        </div>

        <div className="mt-3 grid gap-3">
          {visibleCustomers.map((customer) => (
            <article
              key={customer.id}
              className="rounded-2xl border border-[#e8eef0] bg-white p-4 transition hover:border-[#b8ddd5] hover:shadow-sm"
            >
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#e8f7f3] text-xl font-extrabold text-[#0f766e]">
                    {customer.name.trim().charAt(0) || 'ع'}
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="break-words font-extrabold text-[#17364b]">
                        {customer.name}
                      </h3>

                      {customer.status === 'inactive' && (
                        <span className="rounded-full bg-[#f1f3f5] px-2.5 py-1 text-xs font-bold text-[#64748b]">
                          مؤرشف
                        </span>
                      )}
                    </div>

                    <p className="mt-1 text-sm text-[#718391]">
                      {customer.phone || 'لا يوجد رقم هاتف مسجل'}
                    </p>

                    {customer.address && (
                      <p className="mt-1 break-words text-xs text-[#94a3ad]">
                        {customer.address}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 rounded-xl bg-[#f7fbfa] p-3 sm:min-w-[270px]">
                  <div>
                    <p className="text-xs text-[#81939c]">
                      عدد الفواتير
                    </p>
                    <p className="mt-1 font-extrabold text-[#17364b]">
                      {formatNumber(Number(customer.total_orders ?? 0))}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-[#81939c]">
                      صافي المشتريات
                    </p>
                    <p className="mt-1 text-sm font-extrabold text-[#0f766e]">
                      {formatMoney(customer.net_purchase_total)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Link
                    href={`/customers/${customer.id}`}
                    className="inline-flex items-center justify-center rounded-xl bg-[#0f766e] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#115e59]"
                  >
                    عرض الملف
                  </Link>

                  <button
                    type="button"
                    onClick={() => openEditForm(customer)}
                    disabled={busy || customer.status === 'inactive'}
                    className="rounded-xl border border-[#cfe2df] px-4 py-2.5 text-sm font-bold text-[#0f766e] transition hover:bg-[#eaf8f5] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    تعديل البيانات
                  </button>

                  {customer.status !== 'inactive' && (
                    <button
                      type="button"
                      onClick={() => handleArchive(customer)}
                      disabled={busy}
                      className="rounded-xl border border-[#f0d7d7] px-4 py-2.5 text-sm font-bold text-[#b45353] transition hover:bg-[#fff5f5] disabled:opacity-50"
                    >
                      أرشفة
                    </button>
                  )}
                </div>
              </div>

              {customer.notes && (
                <div className="mt-3 rounded-xl border-r-2 border-[#9acfc4] bg-[#f8fbfa] px-3 py-2 text-xs leading-6 text-[#6c7f89]">
                  <span className="font-bold">ملاحظات: </span>
                  {customer.notes}
                </div>
              )}
            </article>
          ))}

          {visibleCustomers.length === 0 && (
            <div className="rounded-2xl border border-dashed border-[#d5e3e3] px-4 py-12 text-center">
              <div className="text-4xl">👥</div>

              <h3 className="mt-3 font-extrabold text-[#17364b]">
                {search
                  ? 'لا توجد نتائج مطابقة'
                  : showArchived
                    ? 'لا يوجد عملاء مؤرشفون'
                    : 'لم تتم إضافة عملاء بعد'}
              </h3>

              <p className="mt-2 text-sm text-[#91a0a8]">
                {search
                  ? 'جرّب البحث باسم مختلف أو رقم هاتف آخر.'
                  : showArchived
                    ? 'سيظهر هنا العملاء الذين تمت أرشفتهم.'
                    : 'يمكنك إضافة أول عميل والبدء في تسجيل تعاملاته.'}
              </p>

              {!search && !showArchived && (
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="mt-4 rounded-xl bg-[#0f766e] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#115e59]"
                >
                  إضافة أول عميل
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {editing && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-[#102b3b]/50 p-3 backdrop-blur-sm">
          <form
            key={editing.id || 'new-customer'}
            onSubmit={handleSubmit}
            className="my-auto grid w-full max-w-xl gap-4 rounded-3xl border border-[#e2ecea] bg-white p-5 shadow-2xl md:p-7"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-[#0f766e]">
                  إدارة العملاء
                </span>

                <h2 className="mt-1 text-xl font-extrabold text-[#17364b]">
                  {editing.id ? 'تعديل بيانات العميل' : 'إضافة عميل جديد'}
                </h2>

                <p className="mt-1 text-sm text-[#84949c]">
                  أدخل البيانات الأساسية للعميل.
                </p>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => setEditing(null)}
                aria-label="إغلاق"
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#f1f5f5] text-lg text-[#647780] hover:bg-[#e5eeee] disabled:opacity-50"
              >
                ×
              </button>
            </div>

            <div>
              <label className="mb-2 block text-sm font-bold text-[#425966]">
                اسم العميل *
              </label>
              <input
                required
                autoFocus
                name="name"
                defaultValue={editing.name}
                placeholder="اسم العميل بالكامل"
                className="w-full rounded-xl border border-[#dce6e8] px-4 py-3 text-sm outline-none focus:border-[#0f9b8e] focus:ring-2 focus:ring-[#0f9b8e]/10"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-bold text-[#425966]">
                رقم الهاتف
              </label>
              <input
                name="phone"
                type="tel"
                defaultValue={editing.phone}
                placeholder="01xxxxxxxxx"
                dir="auto"
                className="w-full rounded-xl border border-[#dce6e8] px-4 py-3 text-sm outline-none focus:border-[#0f9b8e] focus:ring-2 focus:ring-[#0f9b8e]/10"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-bold text-[#425966]">
                العنوان
              </label>
              <input
                name="address"
                defaultValue={editing.address}
                placeholder="عنوان العميل"
                className="w-full rounded-xl border border-[#dce6e8] px-4 py-3 text-sm outline-none focus:border-[#0f9b8e] focus:ring-2 focus:ring-[#0f9b8e]/10"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-bold text-[#425966]">
                ملاحظات
              </label>
              <textarea
                name="notes"
                rows={3}
                defaultValue={editing.notes}
                placeholder="أي معلومات إضافية عن العميل..."
                className="w-full resize-y rounded-xl border border-[#dce6e8] px-4 py-3 text-sm outline-none focus:border-[#0f9b8e] focus:ring-2 focus:ring-[#0f9b8e]/10"
              />
            </div>

            <div className="rounded-xl bg-[#f1f9f7] p-3 text-xs leading-6 text-[#54716e]">
              فواتير العميل وسجل مشترياته يظلان محفوظين عند تعديل
              بياناته أو أرشفته. لا يتم إنشاء مديونية أو دفعات جزئية
              من هذه الشاشة.
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-xl bg-red-50 p-3 text-sm font-bold text-red-700"
              >
                {error}
              </p>
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditing(null)}
                className="flex-1 rounded-xl border border-[#dce5e8] px-4 py-3 text-sm font-bold text-[#526575] hover:bg-[#f7fafa] disabled:opacity-50"
              >
                إلغاء
              </button>

              <button
                type="submit"
                disabled={busy}
                className="flex-1 rounded-xl bg-[#0f766e] px-4 py-3 text-sm font-extrabold text-white transition hover:bg-[#115e59] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? 'جارٍ الحفظ...' : 'حفظ بيانات العميل'}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  )
}

function SummaryCard({
  label,
  value,
  description,
  icon,
}: {
  label: string
  value: string
  description: string
  icon: string
}) {
  return (
    <div className="rounded-2xl border border-[#e5efed] bg-[#fbfefd] p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold text-[#71858d]">
          {label}
        </span>

        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#e7f6f2] text-lg">
          {icon}
        </span>
      </div>

      <p className="mt-3 break-words text-2xl font-extrabold text-[#17364b]">
        {value}
      </p>

      <p className="mt-1 text-xs text-[#91a0a8]">
        {description}
      </p>
    </div>
  )
}
