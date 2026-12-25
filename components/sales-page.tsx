'use client'

import { useEffect, useRef, useState } from 'react'
import { getSalesPage } from '@/app/actions/sales'
import {
  Search,
  ReceiptText,
  Wallet,
  CircleDollarSign,
  CalendarDays,
  Printer,
  X,
  FileText,
  UserRound,
  Phone,
  Store,
  CreditCard,
  Package,
  Filter,
  RotateCcw,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react'

type Relation<T> = T | T[] | null

type SaleItem = {
  id: string
  quantity: number
  unit_price: number
  discount: number
  dokkan_product_variants: Relation<{
    sku: string | null
    size: string | null
    color: string | null
    dokkan_products: Relation<{ name: string }>
  }>
}

type SalesSummary = {
  totalSales: number
  totalPaid: number
  totalRemaining: number
  totalDiscount: number
  totalTax: number
}

export type DokkanSale = {
  id: string
  branch_id: string
  subtotal: number
  discount: number
  tax_enabled: boolean | null
  tax_rate: number | null
  tax_amount: number | null
  total: number
  amount_paid: number
  remaining: number
  payment_method: string
  status: string
  notes: string | null
  created_at: string
  dokkan_branches: Relation<{ name: string }>
  dokkan_customers: Relation<{ name: string; phone: string | null }>
  dokkan_sale_items: SaleItem[]
}

function one<T>(value: Relation<T> | undefined): T | null {
  if (!value) return null
  return Array.isArray(value) ? value[0] ?? null : value as T
}

const money = (value: number) =>
  `${Number(value || 0).toLocaleString('ar-EG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ج.م`

const invoiceNumber = (id: string) =>
  `INV-${id.slice(0, 8).toUpperCase()}`

const paymentLabel = (value: string) => ({
  cash: 'نقدي',
  card: 'بطاقة',
  transfer: 'تحويل',
}[value] || value)

const statusLabel = (value: string) => ({
  completed: 'مكتملة',
  returned: 'مسترجعة',
  partially_returned: 'مرتجع جزئي',
}[value] || value)

function statusStyle(value: string) {
  if (value === 'completed') {
    return 'bg-emerald-50 text-emerald-700 ring-emerald-200'
  }

  if (value === 'returned') {
    return 'bg-rose-50 text-rose-700 ring-rose-200'
  }

  if (value === 'partially_returned') {
    return 'bg-amber-50 text-amber-700 ring-amber-200'
  }

  return 'bg-slate-100 text-slate-700 ring-slate-200'
}

function SummaryCard({
  title,
  value,
  icon: Icon,
  accent,
}: {
  title: string
  value: string
  icon: typeof ReceiptText
  accent: 'brand' | 'green' | 'orange'
}) {
  const styles = {
    brand: 'bg-teal-50 text-teal-700',
    green: 'bg-emerald-50 text-emerald-700',
    orange: 'bg-amber-50 text-amber-700',
  }

  return (
    <article className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-slate-500">{title}</p>

        <span className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${styles[accent]}`}>
          <Icon size={21} />
        </span>
      </div>

      <p className="mt-4 break-words text-xl font-extrabold tracking-tight text-[#142B45] sm:text-2xl">
        {value}
      </p>
    </article>
  )
}

export default function SalesPage({
  initialSales,
  initialTotalCount,
  initialPage,
  initialTotalPages,
  initialBranches,
}: {
  initialSales: DokkanSale[]
  initialTotalCount: number
  initialPage: number
  initialTotalPages: number
  initialBranches: { id: string; name: string }[]
}) {
  const [sales, setSales] = useState(initialSales)
  const [branches, setBranches] = useState(initialBranches)
  const [totalCount, setTotalCount] = useState(initialTotalCount)
  const [totalPages, setTotalPages] = useState(
    Math.max(1, initialTotalPages)
  )

  const [summary, setSummary] = useState<SalesSummary>({
    totalSales: 0,
    totalPaid: 0,
    totalRemaining: 0,
    totalDiscount: 0,
    totalTax: 0,
  })
  const [summaryLoaded, setSummaryLoaded] = useState(false)

  const [selected, setSelected] = useState<DokkanSale | null>(null)

  const [search, setSearch] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [branchId, setBranchId] = useState('')
  const [status, setStatus] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('')

  const [page, setPage] = useState(initialPage || 1)

  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')

  const requestId = useRef(0)

  const pageSize = 20
  const paginatedSales = sales
  const safePage = Math.min(page, totalPages)

  const summaryValue = (value: number) =>
    summaryLoaded ? money(value) : loading ? 'جارٍ الحساب...' : '—'

  const hasFilters = Boolean(
    search || from || to || branchId || status || paymentMethod
  )

  function localDateBoundary(value: string, nextDay = false) {
    if (!value) return undefined

    const [year, month, day] = value.split('-').map(Number)

    return new Date(
      year,
      month - 1,
      day + (nextDay ? 1 : 0)
    ).toISOString()
  }

  useEffect(() => {
    const currentRequest = ++requestId.current

    const timer = window.setTimeout(async () => {
      setLoading(true)
      setLoadError('')
      setSummaryLoaded(false)

      try {
        const result = await getSalesPage({
          page,
          pageSize,
          branchId: branchId || undefined,
          status: status || undefined,
          paymentMethod: paymentMethod || undefined,
          fromAt: from
            ? localDateBoundary(from)
            : undefined,
          toAt: to
            ? localDateBoundary(to, true)
            : undefined,
          search: search.trim() || undefined,
        })

        if (currentRequest !== requestId.current) {
          return
        }

        if (!result.ok) {
          setLoadError(
            result.message || 'تعذر تحميل فواتير المبيعات'
          )
          setLoading(false)
          return
        }

        setSales(result.data.sales as DokkanSale[])
        setBranches(result.data.branches)
        setTotalCount(result.data.totalCount)
        setTotalPages(Math.max(1, result.data.totalPages))
        setPage(result.data.page)

        setSummary(result.data.summary)
        setSummaryLoaded(true)

        setSelected((current) =>
          current &&
          result.data.sales.some(
            (sale: DokkanSale) => sale.id === current.id
          )
            ? current
            : null
        )

        setLoading(false)
      } catch {
        if (currentRequest !== requestId.current) {
          return
        }

        setLoadError(
          'حدث خطأ أثناء تحميل فواتير المبيعات. حاول مرة أخرى.'
        )

        setLoading(false)
      }
    }, 250)

    return () => window.clearTimeout(timer)
  }, [
    page,
    pageSize,
    branchId,
    status,
    paymentMethod,
    from,
    to,
    search,
  ])

  function resetFilters() {
    setSearch('')
    setFrom('')
    setTo('')
    setBranchId('')
    setStatus('')
    setPaymentMethod('')
    setPage(1)
  }

  function updateFilter(
    callback: (value: string) => void,
    value: string
  ) {
    callback(value)
    setPage(1)
  }

  return (
    <main
      dir="rtl"
      className="mx-auto w-full max-w-7xl min-w-0 space-y-5 p-4 sm:space-y-6 sm:p-6"
    >
      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden !important;
          }

          .invoice-print,
          .invoice-print * {
            visibility: visible !important;
          }

          .invoice-print {
            position: absolute !important;
            inset: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 24px !important;
            background: white !important;
            color: black !important;
            box-shadow: none !important;
          }

          .no-print {
            display: none !important;
          }
        }
      `}</style>

      <header className="no-print flex min-w-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#159B9B]">
            <ReceiptText size={17} />
            إدارة المتجر
          </div>

          <h1 className="text-2xl font-extrabold tracking-tight text-[#142B45] sm:text-3xl">
            المبيعات والفواتير
          </h1>

          <p className="mt-2 text-sm leading-6 text-slate-500">
            متابعة فواتير البيع والمدفوعات والرصيد المتبقي واستعراض تفاصيل كل فاتورة.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-teal-100 bg-teal-50 px-4 py-3 text-sm font-bold text-teal-800">
          <ReceiptText size={18} />
          {totalCount.toLocaleString('ar-EG')} فاتورة
        </div>
      </header>

      <section className="no-print grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <SummaryCard
          title="إجمالي المبيعات لكل النتائج"
          value={summaryValue(summary.totalSales)}
          icon={CircleDollarSign}
          accent="brand"
        />

        <SummaryCard
          title="إجمالي المدفوع"
          value={summaryValue(summary.totalPaid)}
          icon={Wallet}
          accent="green"
        />

        <SummaryCard
          title="إجمالي المتبقي"
          value={summaryValue(summary.totalRemaining)}
          icon={ReceiptText}
          accent="orange"
        />

        <SummaryCard
          title="إجمالي الخصومات"
          value={summaryValue(summary.totalDiscount)}
          icon={CircleDollarSign}
          accent="orange"
        />

        <SummaryCard
          title="إجمالي الضرائب"
          value={summaryValue(summary.totalTax)}
          icon={Wallet}
          accent="brand"
        />
      </section>

      <section className="no-print space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="flex size-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <Filter size={18} />
            </span>

            <div>
              <h2 className="font-extrabold text-[#142B45]">
                البحث والتصفية
              </h2>

              <p className="mt-1 text-xs text-slate-500">
                ابحث عن فاتورة أو حدد الفرع والحالة وطريقة الدفع والفترة الزمنية.
              </p>
            </div>
          </div>

          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold text-teal-700 transition hover:bg-teal-50"
            >
              <RotateCcw size={15} />
              مسح الفلاتر
            </button>
          )}
        </div>

        <div className="relative">
          <Search
            size={19}
            className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-400"
          />

          <input
            value={search}
            onChange={(event) =>
              updateFilter(setSearch, event.target.value)
            }
            placeholder="ابحث باسم العميل أو رقم الهاتف أو رقم الفاتورة..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3.5 pr-11 pl-4 text-sm text-[#142B45] outline-none transition placeholder:text-slate-400 focus:border-[#159B9B] focus:bg-white focus:ring-4 focus:ring-teal-50"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <label className="block text-sm font-semibold text-slate-600">
            <span className="mb-2 flex items-center gap-2">
              <Store size={16} className="text-teal-700" />
              الفرع
            </span>

            <select
              value={branchId}
              onChange={(event) =>
                updateFilter(setBranchId, event.target.value)
              }
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-[#142B45] outline-none focus:border-[#159B9B] focus:bg-white"
            >
              <option value="">كل الفروع</option>

              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-sm font-semibold text-slate-600">
            <span className="mb-2 flex items-center gap-2">
              <ReceiptText size={16} className="text-teal-700" />
              حالة الفاتورة
            </span>

            <select
              value={status}
              onChange={(event) =>
                updateFilter(setStatus, event.target.value)
              }
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-[#142B45] outline-none focus:border-[#159B9B] focus:bg-white"
            >
              <option value="">كل الحالات</option>
              <option value="completed">مكتملة</option>
              <option value="returned">مسترجعة</option>
              <option value="partially_returned">مرتجع جزئي</option>
            </select>
          </label>

          <label className="block text-sm font-semibold text-slate-600">
            <span className="mb-2 flex items-center gap-2">
              <CreditCard size={16} className="text-teal-700" />
              طريقة الدفع
            </span>

            <select
              value={paymentMethod}
              onChange={(event) =>
                updateFilter(setPaymentMethod, event.target.value)
              }
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-[#142B45] outline-none focus:border-[#159B9B] focus:bg-white"
            >
              <option value="">كل طرق الدفع</option>
              <option value="cash">نقدي</option>
              <option value="card">بطاقة</option>
              <option value="transfer">تحويل</option>
            </select>
          </label>

          <label className="block text-sm font-semibold text-slate-600">
            <span className="mb-2 flex items-center gap-2">
              <CalendarDays size={16} className="text-teal-700" />
              من تاريخ
            </span>

            <input
              type="date"
              value={from}
              onChange={(event) =>
                updateFilter(setFrom, event.target.value)
              }
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-[#142B45] outline-none focus:border-[#159B9B] focus:bg-white"
            />
          </label>

          <label className="block text-sm font-semibold text-slate-600">
            <span className="mb-2 flex items-center gap-2">
              <CalendarDays size={16} className="text-teal-700" />
              إلى تاريخ
            </span>

            <input
              type="date"
              value={to}
              onChange={(event) =>
                updateFilter(setTo, event.target.value)
              }
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-[#142B45] outline-none focus:border-[#159B9B] focus:bg-white"
            />
          </label>
        </div>
      </section>

      <section className="no-print min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 sm:p-5">
          <div>
            <h2 className="font-extrabold text-[#142B45]">
              سجل الفواتير
            </h2>

            <p className="mt-1 text-xs text-slate-500">
              عرض {paginatedSales.length.toLocaleString('ar-EG')} فاتورة في الصفحة من أصل {totalCount.toLocaleString('ar-EG')} فاتورة.
            </p>
          </div>

          <span className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-600">
            الصفحة {safePage.toLocaleString('ar-EG')} من {totalPages.toLocaleString('ar-EG')}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-right text-sm">
            <thead className="bg-[#F3F8F8] text-[#526779]">
              <tr>
                <th className="p-4 font-bold">رقم الفاتورة</th>
                <th className="p-4 font-bold">العميل</th>
                <th className="p-4 font-bold">الفرع</th>
                <th className="p-4 font-bold">التاريخ</th>
                <th className="p-4 font-bold">الإجمالي</th>
                <th className="p-4 font-bold">المدفوع</th>
                <th className="p-4 font-bold">المتبقي</th>
                <th className="p-4 font-bold">الحالة</th>
                <th className="p-4 font-bold">التفاصيل</th>
              </tr>
            </thead>

            <tbody>
              {loading && (
                <tr>
                  <td
                    colSpan={9}
                    className="p-6 text-center text-sm font-semibold text-teal-700"
                  >
                    جارٍ تحميل الفواتير...
                  </td>
                </tr>
              )}

              {loadError && (
                <tr>
                  <td
                    colSpan={9}
                    className="p-6 text-center text-sm font-semibold text-rose-700"
                  >
                    {loadError}
                  </td>
                </tr>
              )}

              {!loading &&
                !loadError &&
                paginatedSales.map((sale) => {
                  const customer = one(sale.dokkan_customers)
                  const branch = one(sale.dokkan_branches)

                  return (
                    <tr
                      key={sale.id}
                      className="border-t border-slate-100 transition hover:bg-teal-50/40"
                    >
                      <td className="p-4 font-extrabold text-[#159B9B]">
                        {invoiceNumber(sale.id)}
                      </td>

                      <td className="p-4 font-semibold text-[#142B45]">
                        {customer?.name || 'عميل نقدي'}
                      </td>

                      <td className="p-4 text-slate-600">
                        {branch?.name || '—'}
                      </td>

                      <td className="p-4 whitespace-nowrap text-slate-600">
                        {new Date(sale.created_at).toLocaleString('ar-EG')}
                      </td>

                      <td className="p-4 font-bold text-[#142B45]">
                        {money(sale.total)}
                      </td>

                      <td className="p-4 font-semibold text-emerald-700">
                        {money(sale.amount_paid)}
                      </td>

                      <td className="p-4 font-semibold text-amber-700">
                        {money(sale.remaining)}
                      </td>

                      <td className="p-4">
                        <span className={`inline-flex whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-bold ring-1 ring-inset ${statusStyle(sale.status)}`}>
                          {statusLabel(sale.status)}
                        </span>
                      </td>

                      <td className="p-4">
                        <button
                          type="button"
                          onClick={() => setSelected(sale)}
                          className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#159B9B] px-3 py-2.5 text-xs font-bold text-white transition hover:bg-[#117F80] focus:outline-none focus:ring-4 focus:ring-teal-100"
                        >
                          <FileText size={15} />
                          عرض الفاتورة
                        </button>
                      </td>
                    </tr>
                  )
                })}

              {!loading &&
                !loadError &&
                !paginatedSales.length && (
                  <tr>
                    <td colSpan={9} className="p-12 text-center">
                      <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                        <ReceiptText size={26} />
                      </div>

                      <p className="mt-4 font-bold text-[#142B45]">
                        لا توجد فواتير مطابقة
                      </p>

                      <p className="mt-2 text-sm text-slate-500">
                        جرّب تغيير كلمات البحث أو الفلاتر.
                      </p>

                      {hasFilters && (
                        <button
                          type="button"
                          onClick={resetFilters}
                          className="mt-4 rounded-lg bg-teal-50 px-4 py-2.5 text-xs font-bold text-teal-700 transition hover:bg-teal-100"
                        >
                          مسح الفلاتر
                        </button>
                      )}
                    </td>
                  </tr>
                )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 p-4">
          <p className="text-xs text-slate-500">
            عرض الصفحة {safePage.toLocaleString('ar-EG')} من {totalPages.toLocaleString('ar-EG')}
          </p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || safePage <= 1}
              onClick={() =>
                setPage((current) => Math.max(1, current - 1))
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronRight size={16} />
              السابق
            </button>

            <button
              type="button"
              disabled={loading || safePage >= totalPages}
              onClick={() =>
                setPage((current) => Math.min(totalPages, current + 1))
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              التالي
              <ChevronLeft size={16} />
            </button>
          </div>
        </div>
      </section>

      {selected && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto bg-[#142B45]/60 p-3 backdrop-blur-sm sm:p-6 md:p-8"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSelected(null)
            }
          }}
        >
          <section className="invoice-print mx-auto my-3 max-w-3xl rounded-2xl bg-white p-5 shadow-2xl sm:p-8">
            <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-extrabold text-[#142B45]">
                  تفاصيل الفاتورة
                </h2>

                <p className="mt-1 text-xs text-slate-500">
                  مراجعة وطباعة بيانات عملية البيع.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#159B9B] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#117F80]"
                >
                  <Printer size={17} />
                  طباعة
                </button>

                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600 transition hover:bg-slate-50"
                >
                  <X size={17} />
                  إغلاق
                </button>
              </div>
            </div>

            <div className="border-b-2 border-dashed border-slate-200 pb-6 text-center">
              <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-teal-50 text-[#159B9B]">
                <ReceiptText size={27} />
              </div>

              <h2 className="mt-3 text-2xl font-extrabold text-[#142B45]">
                فاتورة بيع
              </h2>

              <p className="mt-2 font-extrabold text-[#159B9B]">
                {invoiceNumber(selected.id)}
              </p>

              <p className="mt-2 text-sm text-slate-500">
                {new Date(selected.created_at).toLocaleString('ar-EG')}
              </p>

              <span className={`mt-3 inline-flex rounded-full px-3 py-1.5 text-xs font-bold ring-1 ring-inset ${statusStyle(selected.status)}`}>
                {statusLabel(selected.status)}
              </span>
            </div>

            <div className="grid gap-4 border-b border-slate-100 py-6 text-sm sm:grid-cols-2">
              <div className="flex items-start gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                  <UserRound size={17} />
                </span>

                <div>
                  <p className="text-xs text-slate-500">العميل</p>
                  <strong className="mt-1 block text-[#142B45]">
                    {one(selected.dokkan_customers)?.name || 'عميل نقدي'}
                  </strong>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                  <Phone size={17} />
                </span>

                <div>
                  <p className="text-xs text-slate-500">رقم الهاتف</p>
                  <strong className="mt-1 block text-[#142B45]">
                    {one(selected.dokkan_customers)?.phone || '—'}
                  </strong>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                  <Store size={17} />
                </span>

                <div>
                  <p className="text-xs text-slate-500">الفرع</p>
                  <strong className="mt-1 block text-[#142B45]">
                    {one(selected.dokkan_branches)?.name || '—'}
                  </strong>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                  <CreditCard size={17} />
                </span>

                <div>
                  <p className="text-xs text-slate-500">طريقة الدفع</p>
                  <strong className="mt-1 block text-[#142B45]">
                    {paymentLabel(selected.payment_method)}
                  </strong>
                </div>
              </div>
            </div>

            <div className="py-6">
              <h3 className="mb-4 font-extrabold text-[#142B45]">
                أصناف الفاتورة
              </h3>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[500px] text-right text-sm">
                  <thead className="bg-[#F3F8F8] text-slate-600">
                    <tr>
                      <th className="p-3">الصنف</th>
                      <th className="p-3">الكمية</th>
                      <th className="p-3">سعر الوحدة</th>
                      <th className="p-3">الخصم</th>
                      <th className="p-3">الإجمالي</th>
                    </tr>
                  </thead>

                  <tbody>
                    {selected.dokkan_sale_items.map((item) => {
                      const variant = one(item.dokkan_product_variants)
                      const product = one(variant?.dokkan_products)

                      const lineTotal =
                        Number(item.quantity) * Number(item.unit_price) -
                        Number(item.discount)

                      return (
                        <tr
                          key={item.id}
                          className="border-b border-slate-100"
                        >
                          <td className="p-3">
                            <div className="flex items-center gap-2">
                              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                                <Package size={16} />
                              </span>

                              <div>
                                <strong className="text-[#142B45]">
                                  {product?.name || 'منتج'}
                                </strong>

                                <div className="mt-1 text-xs text-slate-500">
                                  {[
                                    variant?.size,
                                    variant?.color,
                                    variant?.sku,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="p-3">
                            {Number(item.quantity).toLocaleString('ar-EG')}
                          </td>

                          <td className="p-3 whitespace-nowrap">
                            {money(item.unit_price)}
                          </td>

                          <td className="p-3 whitespace-nowrap">
                            {money(item.discount)}
                          </td>

                          <td className="p-3 whitespace-nowrap font-bold text-[#142B45]">
                            {money(lineTotal)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="mr-auto max-w-sm space-y-3 rounded-xl bg-slate-50 p-4 text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">المجموع الفرعي</span>
                <strong className="text-[#142B45]">
                  {money(selected.subtotal)}
                </strong>
              </div>

              <div className="flex justify-between gap-3">
                <span className="text-slate-500">الخصم</span>
                <strong className="text-[#142B45]">
                  {money(selected.discount)}
                </strong>
              </div>

              {selected.tax_enabled && (
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">
                    الضريبة ({Number(selected.tax_rate || 0).toLocaleString('ar-EG')}%)
                  </span>

                  <strong className="text-[#142B45]">
                    {money(Number(selected.tax_amount || 0))}
                  </strong>
                </div>
              )}

              <div className="flex justify-between gap-3 border-t border-slate-200 pt-3 text-base">
                <span className="font-bold text-[#142B45]">
                  الإجمالي
                </span>

                <strong className="text-[#142B45]">
                  {money(selected.total)}
                </strong>
              </div>

              <div className="flex justify-between gap-3 text-emerald-700">
                <span>المدفوع</span>
                <strong>{money(selected.amount_paid)}</strong>
              </div>

              <div className="flex justify-between gap-3 text-amber-700">
                <span>المتبقي</span>
                <strong>{money(selected.remaining)}</strong>
              </div>
            </div>

            {selected.notes && (
              <div className="mt-5 rounded-xl border border-slate-200 p-4 text-sm">
                <p className="mb-2 font-bold text-[#142B45]">
                  ملاحظات
                </p>

                <p className="leading-7 text-slate-600">
                  {selected.notes}
                </p>
              </div>
            )}

            <div className="mt-8 border-t border-dashed border-slate-200 pt-5 text-center">
              <p className="font-bold text-[#142B45]">
                شكراً لتعاملكم معنا
              </p>

              <p className="mt-1 text-xs text-slate-400">
                Dokkan · إدارة متجرك بذكاء
              </p>
            </div>
          </section>
        </div>
      )}
    </main>
  )
}