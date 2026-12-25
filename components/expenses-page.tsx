'use client'

import {
  useMemo,
  useState,
  useTransition,
  type FormEvent,
  type ReactNode,
} from 'react'
import { useRouter } from 'next/navigation'
import {
  Wallet,
  Receipt,
  TrendingDown,
  Plus,
  Search,
  CalendarDays,
  Building2,
  Tag,
  FileText,
  CheckCircle2,
  AlertCircle,
  X,
  Filter,
  RotateCcw,
} from 'lucide-react'

import { createExpense } from '@/app/actions/expenses'

type PaymentMethod = 'cash' | 'card' | 'bank_transfer'

const paymentMethodLabels: Record<PaymentMethod, string> = {
  cash: 'نقدي',
  card: 'بطاقة',
  bank_transfer: 'تحويل بنكي',
}

type Branch = {
  id: string
  name: string
}

type Expense = {
  id: string
  branch_id: string
  branchName: string
  title: string
  category: string
  amount: number
  payment_method: PaymentMethod
  notes: string | null
  created_at: string
}

type Props = {
  branches: Branch[]
  initialExpenses: Expense[]
}

type StatCardProps = {
  label: string
  value: string
  icon: ReactNode
  tone?: 'brand' | 'success' | 'warning'
  description?: string
}

const categories = [
  'إيجار',
  'رواتب',
  'كهرباء ومياه',
  'نقل وشحن',
  'صيانة',
  'تسويق',
  'تشغيل',
  'أخرى',
]

const money = (value: number) =>
  `${Number(value || 0).toLocaleString('ar-EG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ج.م`

const formatDate = (value: string) => {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return '—'
  }

  return date.toLocaleDateString('ar-EG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

function StatCard({
  label,
  value,
  icon,
  tone = 'brand',
  description,
}: StatCardProps) {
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
        <p className="text-xs font-bold text-[var(--muted)]">
          {label}
        </p>

        <p className="mt-1 break-words text-xl font-extrabold tabular-nums text-[var(--foreground)] sm:text-2xl">
          {value}
        </p>

        {description && (
          <p className="mt-1 text-[11px] text-[var(--muted)]">
            {description}
          </p>
        )}
      </div>
    </div>
  )
}

function Field({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <label className="flex min-w-0 flex-col gap-2">
      <span className="dokkan-label">{label}</span>
      {children}
    </label>
  )
}

export default function ExpensesPage({
  branches,
  initialExpenses,
}: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  // بيانات نموذج المصروف
  const [branchId, setBranchId] = useState(
    branches[0]?.id ?? ''
  )
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('تشغيل')
  const [amount, setAmount] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
  const [notes, setNotes] = useState('')

  // البحث والتصفية
  const [search, setSearch] = useState('')
  const [branchFilter, setBranchFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')

  // رسائل الحالة
  const [message, setMessage] = useState('')
  const [errorMessage, setErrorMessage] = useState('')

  const now = new Date()

  const monthStart = new Date(
    now.getFullYear(),
    now.getMonth(),
    1
  )

  const total = useMemo(
    () =>
      initialExpenses.reduce(
        (sum, expense) =>
          sum + Number(expense.amount || 0),
        0
      ),
    [initialExpenses]
  )

  const monthlyTotal = useMemo(
    () =>
      initialExpenses.reduce((sum, expense) => {
        const date = new Date(expense.created_at)

        if (
          !Number.isNaN(date.getTime()) &&
          date >= monthStart
        ) {
          return sum + Number(expense.amount || 0)
        }

        return sum
      }, 0),
    [initialExpenses, monthStart.getTime()]
  )

  const categoryCount = useMemo(
    () => new Set(initialExpenses.map((expense) => expense.category)).size,
    [initialExpenses]
  )

  // نعرض الفروع النشطة في النموذج،
  // ونحتفظ بأسماء الفروع الموجودة في السجل للتصفية.
  const availableBranches = useMemo(() => {
    const map = new Map<string, string>()

    branches.forEach((branch) => {
      map.set(branch.id, branch.name)
    })

    initialExpenses.forEach((expense) => {
      if (!map.has(expense.branch_id)) {
        map.set(
          expense.branch_id,
          expense.branchName || 'فرع غير معروف'
        )
      }
    })

    return Array.from(map.entries()).map(([id, name]) => ({
      id,
      name,
    }))
  }, [branches, initialExpenses])

  const visibleExpenses = useMemo(() => {
    const query = search.trim().toLowerCase()

    return initialExpenses.filter((expense) => {
      const matchesSearch =
        !query ||
        [
          expense.title,
          expense.category,
          expense.branchName,
          expense.notes ?? '',
        ]
          .join(' ')
          .toLowerCase()
          .includes(query)

      const matchesBranch =
        branchFilter === 'all' ||
        expense.branch_id === branchFilter

      const matchesCategory =
        categoryFilter === 'all' ||
        expense.category === categoryFilter

      return (
        matchesSearch &&
        matchesBranch &&
        matchesCategory
      )
    })
  }, [
    initialExpenses,
    search,
    branchFilter,
    categoryFilter,
  ])

  const filteredTotal = useMemo(
    () =>
      visibleExpenses.reduce(
        (sum, expense) =>
          sum + Number(expense.amount || 0),
        0
      ),
    [visibleExpenses]
  )

  const hasActiveFilters =
    search.trim() !== '' ||
    branchFilter !== 'all' ||
    categoryFilter !== 'all'

  function resetFilters() {
    setSearch('')
    setBranchFilter('all')
    setCategoryFilter('all')
  }

  function resetForm() {
    setTitle('')
    setAmount('')
    setNotes('')
    setCategory('تشغيل')
    setPaymentMethod('cash')
    setBranchId(branches[0]?.id ?? '')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    setMessage('')
    setErrorMessage('')

    const trimmedTitle = title.trim()
    const trimmedNotes = notes.trim()
    const numericAmount = Number(amount)

    if (!branchId || !trimmedTitle || !category || !amount) {
      setErrorMessage('من فضلك أكمل جميع البيانات المطلوبة.')
      return
    }

    if (
      !Number.isFinite(numericAmount) ||
      numericAmount <= 0
    ) {
      setErrorMessage('أدخل مبلغًا صحيحًا أكبر من صفر.')
      return
    }

    if (numericAmount > 999999999999) {
      setErrorMessage('المبلغ المدخل أكبر من الحد المسموح.')
      return
    }

    startTransition(async () => {
      try {
        const result = await createExpense({
          branchId,
          title: trimmedTitle,
          category,
          amount: numericAmount,
          paymentMethod,
          notes: trimmedNotes,
        })

        if (!result.ok) {
          setErrorMessage(result.message)
          return
        }

        resetForm()
        setMessage(result.message)
        router.refresh()
      } catch {
        setErrorMessage(
          'حدث خطأ غير متوقع أثناء حفظ المصروف. حاول مرة أخرى.'
        )
      }
    })
  }

  return (
    <section dir="rtl" className="space-y-6">

      {/* عنوان القسم */}
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-2 text-sm font-bold text-[var(--brand)]">
            <Wallet size={18} />
            <span>الإدارة المالية</span>
          </div>

          <h2 className="text-2xl font-extrabold text-[var(--foreground)] sm:text-3xl">
            المصروفات
          </h2>

          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
            تابع مصروفات نشاطك التجاري وسجل النفقات
            الخاصة بكل فرع من مكان واحد.
          </p>
        </div>

        <a
          href="#add-expense"
          className="dokkan-primary inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-extrabold shadow-sm"
        >
          <Plus size={18} />
          تسجيل مصروف جديد
        </a>
      </div>

      {/* رسائل النجاح والخطأ */}
      {errorMessage && (
        <div
          role="alert"
          className="dokkan-status-danger flex items-start gap-2 p-3 text-sm font-semibold"
        >
          <AlertCircle size={19} className="mt-0.5 shrink-0" />
          <p>{errorMessage}</p>

          <button
            type="button"
            onClick={() => setErrorMessage('')}
            className="mr-auto rounded-lg p-1"
            aria-label="إغلاق رسالة الخطأ"
          >
            <X size={17} />
          </button>
        </div>
      )}

      {message && (
        <div
          role="status"
          className="dokkan-status-success flex items-start gap-2 p-3 text-sm font-semibold"
        >
          <CheckCircle2 size={19} className="mt-0.5 shrink-0" />
          <p>{message}</p>

          <button
            type="button"
            onClick={() => setMessage('')}
            className="mr-auto rounded-lg p-1"
            aria-label="إغلاق رسالة النجاح"
          >
            <X size={17} />
          </button>
        </div>
      )}

      {/* الإحصائيات */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="إجمالي المصروفات"
          value={money(total)}
          icon={<Wallet size={21} />}
          tone="brand"
          description="جميع المصروفات المسجلة"
        />

        <StatCard
          label="مصروفات الشهر الحالي"
          value={money(monthlyTotal)}
          icon={<TrendingDown size={21} />}
          tone="warning"
          description="من بداية الشهر حتى الآن"
        />

        <StatCard
          label="عدد المصروفات"
          value={initialExpenses.length.toLocaleString('ar-EG')}
          icon={<Receipt size={21} />}
          tone="success"
          description="عدد العمليات المسجلة"
        />

        <StatCard
          label="التصنيفات المستخدمة"
          value={categoryCount.toLocaleString('ar-EG')}
          icon={<Tag size={21} />}
          description="عدد أنواع المصروفات"
        />
      </div>

      {/* نموذج إضافة مصروف */}
      <div
        id="add-expense"
        className="dokkan-card scroll-mt-5 overflow-hidden"
      >
        <div className="flex items-center gap-3 border-b border-[var(--line)] bg-[var(--surface-secondary)]/60 p-4 sm:p-5">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand)]">
            <Plus size={22} />
          </div>

          <div className="min-w-0">
            <h3 className="font-extrabold text-[var(--foreground)]">
              تسجيل مصروف جديد
            </h3>

            <p className="mt-1 text-xs text-[var(--muted)]">
              أدخل بيانات المصروف ليتم تسجيله في حسابات الفرع.
            </p>
          </div>
        </div>

        <form onSubmit={submit} className="space-y-5 p-4 sm:p-5">
          <div className="grid gap-4 md:grid-cols-2">

            <Field label="الفرع">
              <select
                value={branchId}
                onChange={(event) => setBranchId(event.target.value)}
                required
                disabled={isPending || branches.length === 0}
                className="dokkan-input"
              >
                <option value="">اختر الفرع</option>

                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="اسم المصروف">
              <input
                type="text"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                required
                maxLength={150}
                disabled={isPending}
                placeholder="مثال: إيجار المحل"
                className="dokkan-input"
              />
            </Field>

            <Field label="تصنيف المصروف">
              <select
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                required
                disabled={isPending}
                className="dokkan-input"
              >
                {categories.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="طريقة الدفع">
              <select
                value={paymentMethod}
                onChange={(event) => setPaymentMethod(event.target.value as PaymentMethod)}
                required
                disabled={isPending}
                className="dokkan-input"
              >
                <option value="cash">نقدي</option>
                <option value="card">بطاقة</option>
                <option value="bank_transfer">تحويل بنكي</option>
              </select>
            </Field>

            <Field label="المبلغ بالجنيه المصري">
              <input
                type="number"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                required
                min="0.01"
                step="0.01"
                max="999999999999"
                disabled={isPending}
                placeholder="0.00"
                className="dokkan-input"
              />
            </Field>

            <div className="md:col-span-2">
              <Field label="ملاحظات إضافية (اختياري)">
                <textarea
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  rows={3}
                  maxLength={1000}
                  disabled={isPending}
                  placeholder="اكتب أي تفاصيل إضافية عن المصروف..."
                  className="dokkan-input resize-y"
                />
              </Field>

              <p className="mt-1 text-left text-[11px] text-[var(--muted)]">
                {notes.length.toLocaleString('ar-EG')} / 1000
              </p>
            </div>
          </div>

          {branches.length === 0 && (
            <div className="dokkan-status-warning flex items-start gap-2 p-3 text-sm font-semibold">
              <AlertCircle size={18} className="mt-0.5 shrink-0" />

              <p>
                لا يوجد فرع نشط يمكن تسجيل المصروف عليه.
                قم بتفعيل فرع أولاً من قسم المتاجر والفروع.
              </p>
            </div>
          )}

          <div className="flex flex-col-reverse gap-2 border-t border-[var(--line)] pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-[var(--muted)]">
              سيتم تسجيل المصروف على الفرع المحدد.
            </p>

            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={resetForm}
                disabled={isPending}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[var(--line)] px-4 py-2.5 text-sm font-bold text-[var(--foreground)] transition hover:bg-[var(--surface-hover)] disabled:opacity-50"
              >
                <RotateCcw size={16} />
                تفريغ الحقول
              </button>

              <button
                type="submit"
                disabled={isPending || branches.length === 0}
                className="dokkan-primary inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-6 py-2.5 text-sm font-extrabold shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Plus size={18} />
                {isPending ? 'جارٍ الحفظ...' : 'حفظ المصروف'}
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* سجل المصروفات */}
      <div className="dokkan-card min-w-0 overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[var(--line)] p-4 sm:p-5">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand)]">
              <Receipt size={20} />
            </div>

            <div>
              <h3 className="font-extrabold text-[var(--foreground)]">
                سجل المصروفات
              </h3>

              <p className="mt-1 text-xs text-[var(--muted)]">
                جميع المصروفات المسجلة في متجرك.
              </p>
            </div>
          </div>

          {/* البحث والتصفية */}
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
            <label className="relative min-w-0 xl:col-span-2">
              <Search
                size={18}
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"
              />

              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="ابحث باسم المصروف أو الملاحظات..."
                className="dokkan-input pr-10"
              />
            </label>

            <label className="relative min-w-0">
              <Building2
                size={17}
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"
              />

              <select
                value={branchFilter}
                onChange={(event) => setBranchFilter(event.target.value)}
                className="dokkan-input pr-9"
                aria-label="تصفية حسب الفرع"
              >
                <option value="all">كل الفروع</option>

                {availableBranches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="relative min-w-0">
              <Filter
                size={17}
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"
              />

              <select
                value={categoryFilter}
                onChange={(event) => setCategoryFilter(event.target.value)}
                className="dokkan-input pr-9"
                aria-label="تصفية حسب التصنيف"
              >
                <option value="all">كل التصنيفات</option>

                {categories.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[var(--muted)]">
              عرض {visibleExpenses.length.toLocaleString('ar-EG')} من{' '}
              {initialExpenses.length.toLocaleString('ar-EG')} مصروف
            </p>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-bold text-[var(--brand)] transition hover:bg-[var(--surface-hover)]"
              >
                <X size={14} />
                مسح التصفية
              </button>
            )}
          </div>
        </div>

        {/* إجمالي النتائج بعد التصفية */}
        {hasActiveFilters && (
          <div className="dokkan-panel-muted mx-4 mt-4 flex flex-wrap items-center justify-between gap-2 p-3 sm:mx-5">
            <span className="text-xs font-bold text-[var(--muted)]">
              إجمالي المبالغ الظاهرة بعد التصفية
            </span>

            <span className="text-sm font-extrabold text-[var(--brand)]">
              {money(filteredTotal)}
            </span>
          </div>
        )}

        {visibleExpenses.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
            <div className="flex size-14 items-center justify-center rounded-2xl bg-[var(--brand-soft)] text-[var(--brand)]">
              <Receipt size={26} />
            </div>

            <h4 className="font-extrabold text-[var(--foreground)]">
              {initialExpenses.length === 0
                ? 'لا توجد مصروفات مسجلة حتى الآن'
                : 'لا توجد نتائج مطابقة'}
            </h4>

            <p className="max-w-md text-sm leading-6 text-[var(--muted)]">
              {initialExpenses.length === 0
                ? 'ابدأ بتسجيل أول مصروف لمتابعة نفقات متجرك.'
                : 'جرّب تغيير كلمات البحث أو خيارات التصفية.'}
            </p>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="dokkan-primary mt-1 inline-flex min-h-10 items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold"
              >
                <RotateCcw size={16} />
                عرض كل المصروفات
              </button>
            )}
          </div>
        ) : (
          <>
            {/* عرض مناسب للموبايل */}
            <div className="space-y-3 p-4 md:hidden">
              {visibleExpenses.map((expense) => (
                <article
                  key={expense.id}
                  className="dokkan-surface min-w-0 p-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-2">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-soft)] text-[var(--brand)]">
                        <Receipt size={17} />
                      </div>

                      <div className="min-w-0">
                        <h4 className="break-words text-sm font-extrabold text-[var(--foreground)]">
                          {expense.title}
                        </h4>

                        <p className="mt-1 text-xs text-[var(--muted)]">
                          {expense.category}
                        </p>
                      </div>
                    </div>

                    <span className="shrink-0 text-sm font-extrabold tabular-nums text-[var(--brand)]">
                      {money(expense.amount)}
                    </span>
                  </div>

                  {expense.notes && (
                    <div className="mt-3 flex items-start gap-2 border-t border-[var(--line)] pt-2 text-xs leading-5 text-[var(--muted)]">
                      <FileText size={14} className="mt-0.5 shrink-0" />
                      <p className="break-words">{expense.notes}</p>
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3 text-xs text-[var(--muted)]">
                    <span className="font-bold text-[var(--foreground)]">
                      طريقة الدفع: {paymentMethodLabels[expense.payment_method] ?? 'غير محددة'}
                    </span>

                    <span className="inline-flex items-center gap-1.5">
                      <Building2 size={14} />
                      {expense.branchName}
                    </span>

                    <span className="inline-flex items-center gap-1.5">
                      <CalendarDays size={14} />
                      {formatDate(expense.created_at)}
                    </span>
                  </div>
                </article>
              ))}
            </div>

            {/* عرض الكمبيوتر والتابلت */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[700px] text-right text-sm">
                <thead className="bg-[var(--table-header)] text-[var(--muted)]">
                  <tr>
                    <th className="p-4 font-bold">المصروف</th>
                    <th className="p-4 font-bold">التصنيف</th>
                    <th className="p-4 font-bold">الفرع</th>
                    <th className="p-4 font-bold">طريقة الدفع</th>
                    <th className="p-4 font-bold">التاريخ</th>
                    <th className="p-4 font-bold">المبلغ</th>
                  </tr>
                </thead>

                <tbody>
                  {visibleExpenses.map((expense) => (
                    <tr
                      key={expense.id}
                      className="border-t border-[var(--line)] transition hover:bg-[var(--table-row-hover)]"
                    >
                      <td className="max-w-[260px] p-4">
                        <p className="break-words font-extrabold text-[var(--foreground)]">
                          {expense.title}
                        </p>

                        {expense.notes && (
                          <p className="mt-1 break-words text-xs leading-5 text-[var(--muted)]">
                            {expense.notes}
                          </p>
                        )}
                      </td>

                      <td className="p-4">
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--surface-secondary)] px-2.5 py-1.5 text-xs font-bold text-[var(--foreground)]">
                          <Tag size={13} />
                          {expense.category}
                        </span>
                      </td>

                      <td className="p-4 text-[var(--muted-strong)]">
                        {expense.branchName}
                      </td>

                      <td className="whitespace-nowrap p-4 text-[var(--muted)]">
                        {paymentMethodLabels[expense.payment_method] ?? 'غير محددة'}
                      </td>

                      <td className="whitespace-nowrap p-4 text-[var(--muted)]">
                        {formatDate(expense.created_at)}
                      </td>

                      <td className="whitespace-nowrap p-4 font-extrabold tabular-nums text-[var(--brand)]">
                        {money(expense.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* ملخص أسفل السجل */}
        {visibleExpenses.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-[var(--line)] bg-[var(--surface-secondary)]/50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs font-semibold text-[var(--muted)]">
              إجمالي المبالغ المعروضة
            </p>

            <p className="text-lg font-extrabold tabular-nums text-[var(--foreground)]">
              {money(filteredTotal)}
            </p>
          </div>
        )}
      </div>
    </section>
  )
}