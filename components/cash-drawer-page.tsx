'use client'

import { useEffect, useState, useTransition } from 'react'
import {
  AlertCircle,
  ArrowDownCircle,
  ArrowUpCircle,
  Banknote,
  CalendarDays,
  CheckCircle2,
  CircleDollarSign,
  LockKeyhole,
  RefreshCw,
  Wallet,
} from 'lucide-react'

import {
  closeCashDay,
  getCashDrawerSnapshot,
  openCashDay,
} from '@/app/actions/cash-drawer'

import type {
  CashDayRecord,
  CashDrawerBranch,
  CashDrawerSnapshot,
} from '@/lib/cash-drawer-repository'

type Props = {
  branches: CashDrawerBranch[]
  initialBranchId: string | null
  initialSnapshot: CashDrawerSnapshot | null
}

function money(value: number | string | null | undefined) {
  const amount = Number(value ?? 0)

  return `${amount.toLocaleString('ar-EG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ج.م`
}

function dateLabel(value: string) {
  if (!value) return '—'

  const [year, month, day] = value.split('-')

  if (!year || !month || !day) return value

  return `${day}/${month}/${year}`
}

function SummaryCard({
  title,
  value,
  icon: Icon,
  description,
}: {
  title: string
  value: number | string | null
  icon: typeof Wallet
  description?: string
}) {
  return (
    <div className="dokkan-card min-w-0 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold text-[var(--muted)]">
            {title}
          </p>

          <p className="mt-3 break-words text-lg font-extrabold tabular-nums text-[var(--foreground)] sm:text-xl">
            {money(value)}
          </p>

          {description && (
            <p className="mt-2 text-[11px] leading-5 text-[var(--muted)]">
              {description}
            </p>
          )}
        </div>

        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand)]">
          <Icon size={19} />
        </span>
      </div>
    </div>
  )
}

function MovementCards({
  cashDay,
}: {
  cashDay: CashDayRecord
}) {
  const movements = [
    {
      title: 'مبيعات نقدية',
      value: cashDay.cash_sales,
      icon: ArrowUpCircle,
      description: 'المبيعات التي تم تحصيلها نقدًا',
    },
    {
      title: 'مرتجعات نقدية',
      value: cashDay.cash_returns,
      icon: ArrowDownCircle,
      description: 'المبالغ التي تم ردها نقدًا للعملاء',
    },
    {
      title: 'مبالغ محصلة من الاستبدال',
      value: cashDay.exchange_collected,
      icon: ArrowUpCircle,
      description: 'فروق الاستبدال المحصلة نقدًا',
    },
    {
      title: 'مبالغ مردودة من الاستبدال',
      value: cashDay.exchange_refunded,
      icon: ArrowDownCircle,
      description: 'فروق الاستبدال المردودة نقدًا',
    },
    {
      title: 'مدفوعات الموردين',
      value: cashDay.supplier_payments,
      icon: ArrowDownCircle,
      description: 'المدفوعات النقدية للموردين',
    },
    {
      title: 'المصروفات النقدية',
      value: cashDay.cash_expenses,
      icon: ArrowDownCircle,
      description: 'المصروفات المدفوعة من الدرج',
    },
  ]

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {movements.map((item) => (
        <SummaryCard
          key={item.title}
          title={item.title}
          value={item.value}
          icon={item.icon}
          description={item.description}
        />
      ))}
    </div>
  )
}

export default function CashDrawerPage({
  branches,
  initialBranchId,
  initialSnapshot,
}: Props) {
  const [branchId, setBranchId] = useState(
    initialBranchId ?? ''
  )

  const [snapshot, setSnapshot] =
    useState<CashDrawerSnapshot | null>(initialSnapshot)

  const [openingBalance, setOpeningBalance] = useState('')
  const [actualBalance, setActualBalance] = useState('')
  const [previousActualBalance, setPreviousActualBalance] =
    useState('')

  const [message, setMessage] = useState('')
  const [messageType, setMessageType] = useState<
    'success' | 'error' | ''
  >('')

  const [isPending, startTransition] = useTransition()

  const cashDay = snapshot?.cashDay ?? null
  const previousCashDay = snapshot?.previousCashDay ?? null

  const isOpen = cashDay?.status === 'open'
  const isClosed = cashDay?.status === 'closed'

  function showMessage(
    text: string,
    type: 'success' | 'error'
  ) {
    setMessage(text)
    setMessageType(type)
  }

  function refreshSnapshot(
    selectedBranchId: string,
    silent = false
  ) {
    if (!selectedBranchId) return

    startTransition(async () => {
      if (!silent) {
        setMessage('')
        setMessageType('')
      }

      const result = await getCashDrawerSnapshot(
        selectedBranchId
      )

      if (!result.ok || !result.snapshot) {
        if (!silent) {
          showMessage(
            result.message || 'تعذر تحديث البيانات.',
            'error'
          )
        }
        return
      }

      setSnapshot(result.snapshot)

      if (!silent) {
        setOpeningBalance('')
        setActualBalance('')
        setPreviousActualBalance('')
      }
    })
  }

  // تحديث الحركات تلقائيًا أثناء اليوم المفتوح.
  useEffect(() => {
    if (!branchId || !isOpen) return

    let active = true
    let refreshing = false

    async function refreshAutomatically() {
      if (
        !active ||
        refreshing ||
        document.visibilityState !== 'visible'
      ) {
        return
      }

      refreshing = true

      try {
        const result = await getCashDrawerSnapshot(branchId)

        if (
          active &&
          result.ok &&
          result.snapshot
        ) {
          setSnapshot(result.snapshot)
        }
      } catch (error) {
        console.error(
          '[CashDrawer] Automatic refresh failed:',
          error
        )
      } finally {
        refreshing = false
      }
    }

    const intervalId = window.setInterval(
      refreshAutomatically,
      15000
    )

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        refreshAutomatically()
      }
    }

    document.addEventListener(
      'visibilitychange',
      handleVisibilityChange
    )

    return () => {
      active = false
      window.clearInterval(intervalId)
      document.removeEventListener(
        'visibilitychange',
        handleVisibilityChange
      )
    }
  }, [branchId, isOpen])

  function handleBranchChange(value: string) {
    setBranchId(value)
    setSnapshot(null)
    setOpeningBalance('')
    setActualBalance('')
    setPreviousActualBalance('')
    setMessage('')
    setMessageType('')

    if (value) {
      refreshSnapshot(value)
    }
  }

  function handleOpenDay() {
    if (!branchId) {
      showMessage('اختر الفرع أولاً.', 'error')
      return
    }

    if (
      snapshot?.requiresOpeningBalance &&
      openingBalance.trim() === ''
    ) {
      showMessage(
        'أدخل المبلغ النقدي الموجود في الدرج عند بداية التشغيل.',
        'error'
      )
      return
    }

    startTransition(async () => {
      setMessage('')
      setMessageType('')

      const result = await openCashDay({
        branchId,
        openingBalance,
      })

      if (!result.ok) {
        showMessage(result.message, 'error')
        return
      }

      if (result.snapshot) {
        setSnapshot(result.snapshot)
      }

      setOpeningBalance('')
      showMessage(result.message, 'success')
    })
  }

  function handleCloseDay() {
    if (!branchId) {
      showMessage('اختر الفرع أولاً.', 'error')
      return
    }

    if (actualBalance.trim() === '') {
      showMessage(
        'أدخل المبلغ الفعلي الموجود في الدرج قبل الإغلاق.',
        'error'
      )
      return
    }

    startTransition(async () => {
      setMessage('')
      setMessageType('')

      const result = await closeCashDay({
        branchId,
        actualBalance,
      })

      if (!result.ok) {
        showMessage(result.message, 'error')
        return
      }

      if (result.snapshot) {
        setSnapshot(result.snapshot)
      }

      setActualBalance('')
      setPreviousActualBalance('')
      showMessage(result.message, 'success')
    })
  }

  function handleClosePreviousDay() {
    if (!branchId || !previousCashDay) {
      showMessage(
        'لا توجد يومية سابقة مفتوحة لإغلاقها.',
        'error'
      )
      return
    }

    if (previousActualBalance.trim() === '') {
      showMessage(
        'أدخل الرصيد الفعلي الموجود في الدرج قبل إغلاق اليوم السابق.',
        'error'
      )
      return
    }

    startTransition(async () => {
      setMessage('')
      setMessageType('')

      const result = await closeCashDay({
        branchId,
        businessDate: previousCashDay.business_date,
        actualBalance: previousActualBalance,
      })

      if (!result.ok) {
        showMessage(result.message, 'error')
        return
      }

      if (result.snapshot) {
        setSnapshot(result.snapshot)
      }

      setPreviousActualBalance('')

      showMessage(
        'تم إغلاق يومية ' +
          dateLabel(previousCashDay.business_date) +
          ' بنجاح. ' +
          result.message,
        'success'
      )
    })
  }

  if (branches.length === 0) {
    return (
      <section className="dokkan-card p-6 text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-[var(--brand-soft)] text-[var(--brand)]">
          <Wallet size={26} />
        </div>

        <h2 className="mt-4 text-lg font-extrabold text-[var(--foreground)]">
          لا توجد فروع متاحة
        </h2>

        <p className="mt-2 text-sm leading-7 text-[var(--muted)]">
          لا يوجد فرع نشط أو فرع مسند إليك لإدارة درج النقدية.
        </p>
      </section>
    )
  }

  return (
    <section className="space-y-5">
      <div className="dokkan-card space-y-4 p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--brand-soft)] text-[var(--brand)]">
              <Wallet size={23} />
            </span>

            <div>
              <h2 className="text-lg font-extrabold text-[var(--foreground)]">
                درج النقدية وإغلاق اليوم
              </h2>

              <p className="mt-1 text-xs leading-5 text-[var(--muted)]">
                متابعة رصيد الدرج ومطابقة النقدية الفعلية مع الحركات المسجلة.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => refreshSnapshot(branchId)}
            disabled={isPending || !branchId}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-[var(--line)] px-4 py-2 text-sm font-bold text-[var(--foreground)] transition hover:bg-[var(--surface-secondary)] disabled:opacity-50"
          >
            <RefreshCw
              size={16}
              className={isPending ? 'animate-spin' : ''}
            />
            تحديث البيانات
          </button>
        </div>

        {isOpen && (
          <p className="text-[11px] font-semibold text-[var(--muted)]">
            <span className="inline-block size-2 rounded-full bg-emerald-500 ml-1" />
            تحديث تلقائي للحركات كل 15 ثانية أثناء فتح اليوم.
          </p>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-2 block text-xs font-bold text-[var(--muted)]">
              الفرع
            </span>

            <select
              value={branchId}
              onChange={(event) =>
                handleBranchChange(event.target.value)
              }
              disabled={isPending}
              className="dokkan-input"
            >
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </select>
          </label>

          <div className="flex min-h-12 items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface-secondary)] px-3">
            <CalendarDays
              size={18}
              className="shrink-0 text-[var(--brand)]"
            />

            <div>
              <p className="text-[10px] font-bold text-[var(--muted)]">
                تاريخ يوم العمل بتوقيت القاهرة
              </p>

              <p className="mt-1 text-sm font-extrabold text-[var(--foreground)]">
                {dateLabel(
                  snapshot?.businessDate ??
                    initialSnapshot?.businessDate ??
                    ''
                )}
              </p>
            </div>
          </div>
        </div>

        {message && (
          <div
            className={`flex items-start gap-2 rounded-xl border p-3 text-sm font-semibold ${
              messageType === 'success'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700'
                : 'border-red-500/30 bg-red-500/10 text-red-600'
            }`}
          >
            {messageType === 'success' ? (
              <CheckCircle2
                size={18}
                className="mt-0.5 shrink-0"
              />
            ) : (
              <AlertCircle
                size={18}
                className="mt-0.5 shrink-0"
              />
            )}

            <p>{message}</p>
          </div>
        )}
      </div>

      {!snapshot && (
        <div className="dokkan-card p-6 text-center">
          <p className="text-sm font-semibold text-[var(--muted)]">
            {isPending
              ? 'جارٍ تحميل بيانات الفرع...'
              : 'اختر الفرع لعرض حالة درج النقدية.'}
          </p>
        </div>
      )}

      {previousCashDay && previousCashDay.status === 'open' && (
        <div className="dokkan-card space-y-4 border border-amber-500/30 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600">
              <AlertCircle size={21} />
            </span>

            <div className="min-w-0">
              <h3 className="font-extrabold text-[var(--foreground)]">
                توجد يومية سابقة مفتوحة تحتاج إلى الإغلاق
              </h3>

              <p className="mt-1 text-sm leading-6 text-[var(--muted)]">
                يومية بتاريخ {dateLabel(previousCashDay.business_date)} لم يتم إغلاقها بعد. راجع الحركات، وعدّ النقدية الموجودة فعليًا، ثم أغلقها قبل فتح يوم جديد.
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <SummaryCard
              title="الرصيد الافتتاحي لليوم السابق"
              value={previousCashDay.opening_balance}
              icon={Wallet}
              description="الرصيد الذي بدأ به يوم العمل السابق"
            />

            <SummaryCard
              title="الرصيد المتوقع لليوم السابق"
              value={previousCashDay.expected_balance}
              icon={CircleDollarSign}
              description="محسوب من الحركات المسجلة في ذلك اليوم"
            />
          </div>

          <div>
            <h4 className="mb-3 text-sm font-extrabold text-[var(--foreground)]">
              حركات يوم {dateLabel(previousCashDay.business_date)}
            </h4>

            <MovementCards cashDay={previousCashDay} />
          </div>

          <label className="block">
            <span className="mb-2 block text-xs font-bold text-[var(--muted)]">
              الرصيد الفعلي الموجود في الدرج عن اليوم السابق
            </span>

            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={previousActualBalance}
              onChange={(event) =>
                setPreviousActualBalance(event.target.value)
              }
              disabled={isPending}
              placeholder="أدخل المبلغ الذي قمت بعدّه فعليًا"
              className="dokkan-input"
            />
          </label>

          <button
            type="button"
            onClick={handleClosePreviousDay}
            disabled={isPending}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--navy)] px-5 py-3 text-sm font-extrabold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
          >
            <LockKeyhole size={17} />

            {isPending
              ? 'جارٍ إغلاق اليوم السابق...'
              : 'إغلاق اليومية السابقة'}
          </button>

          <p className="text-[11px] leading-5 text-[var(--muted)]">
            لن يتم تعديل أي رصيد تلقائيًا. سيتم تسجيل الرصيد الفعلي الذي تدخله وحساب فرق المطابقة من خلال إجراء الإغلاق المعتمد.
          </p>
        </div>
      )}

      {snapshot && !cashDay && (
        <div className="dokkan-card space-y-4 p-4 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand)]">
              <Banknote size={21} />
            </span>

            <div>
              <h3 className="font-extrabold text-[var(--foreground)]">
                لم يتم فتح درج النقدية لهذا اليوم
              </h3>

              <p className="mt-1 text-sm leading-6 text-[var(--muted)]">
                يجب فتح يوم العمل قبل تسجيل أي حركة مالية على هذا الفرع.
              </p>
            </div>
          </div>

          {snapshot.previousDayStatus === 'open' && (
            <div className="dokkan-status-warning flex items-start gap-2 p-3 text-sm font-semibold">
              <AlertCircle
                size={18}
                className="mt-0.5 shrink-0"
              />

              <p>
                يوجد يوم سابق غير مغلق. أغلق اليوم السابق أولاً قبل فتح يوم جديد.
              </p>
            </div>
          )}

          {snapshot.requiresOpeningBalance && (
            <label className="block">
              <span className="mb-2 block text-xs font-bold text-[var(--muted)]">
                الرصيد الافتتاحي الفعلي بالدرج
              </span>

              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={openingBalance}
                onChange={(event) =>
                  setOpeningBalance(event.target.value)
                }
                disabled={isPending}
                placeholder="مثال: 1500.00"
                className="dokkan-input"
              />

              <span className="mt-2 block text-[11px] leading-5 text-[var(--muted)]">
                يُطلب هذا المبلغ في أول يوم تشغيل فقط. بعد ذلك يتم ترحيل الرصيد الفعلي من آخر يوم مغلق.
              </span>
            </label>
          )}

          <button
            type="button"
            onClick={handleOpenDay}
            disabled={
              isPending ||
              snapshot.previousDayStatus === 'open'
            }
            className="dokkan-primary inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-extrabold disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
          >
            <LockKeyhole size={17} />

            {isPending
              ? 'جارٍ فتح اليوم...'
              : 'فتح درج النقدية'}
          </button>
        </div>
      )}

      {cashDay && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <SummaryCard
              title="الرصيد الافتتاحي"
              value={cashDay.opening_balance}
              icon={Wallet}
              description="الرصيد المرحّل أو المدخل عند بداية اليوم"
            />

            <SummaryCard
              title="الرصيد المتوقع"
              value={cashDay.expected_balance}
              icon={CircleDollarSign}
              description="الناتج المحسوب من الحركات النقدية المسجلة"
            />

            {isClosed && (
              <>
                <SummaryCard
                  title="الرصيد الفعلي"
                  value={cashDay.actual_balance}
                  icon={Banknote}
                  description="المبلغ الذي تم عده فعليًا عند الإغلاق"
                />

                <SummaryCard
                  title="فرق المطابقة"
                  value={cashDay.difference}
                  icon={RefreshCw}
                  description="الفرق بين الرصيد الفعلي والمتوقع"
                />
              </>
            )}
          </div>

          <div className="space-y-3">
            <div>
              <h3 className="text-base font-extrabold text-[var(--foreground)]">
                تفاصيل حركة النقدية
              </h3>

              <p className="mt-1 text-xs text-[var(--muted)]">
                الحركات المعروضة تخص هذا الفرع ويوم العمل الحالي فقط.
              </p>
            </div>

            <MovementCards cashDay={cashDay} />
          </div>

          {isOpen && (
            <div className="dokkan-card space-y-4 p-4 sm:p-5">
              <div className="flex items-start gap-3">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand)]">
                  <LockKeyhole size={21} />
                </span>

                <div>
                  <h3 className="font-extrabold text-[var(--foreground)]">
                    إغلاق يوم العمل
                  </h3>

                  <p className="mt-1 text-sm leading-6 text-[var(--muted)]">
                    عدّ النقدية الموجودة فعليًا في الدرج، ثم أدخل إجمالي المبلغ لإتمام المطابقة.
                  </p>
                </div>
              </div>

              <div className="dokkan-panel-muted rounded-xl p-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-bold text-[var(--muted)]">
                    الرصيد المتوقع حاليًا
                  </span>

                  <strong className="text-base font-extrabold tabular-nums text-[var(--foreground)]">
                    {money(cashDay.expected_balance)}
                  </strong>
                </div>
              </div>

              <label className="block">
                <span className="mb-2 block text-xs font-bold text-[var(--muted)]">
                  الرصيد الفعلي بعد العد
                </span>

                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={actualBalance}
                  onChange={(event) =>
                    setActualBalance(event.target.value)
                  }
                  disabled={isPending}
                  placeholder="أدخل المبلغ الموجود فعليًا"
                  className="dokkan-input"
                />
              </label>

              <button
                type="button"
                onClick={handleCloseDay}
                disabled={isPending}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--navy)] px-5 py-3 text-sm font-extrabold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
              >
                <LockKeyhole size={17} />

                {isPending
                  ? 'جارٍ حفظ الإغلاق...'
                  : 'تأكيد إغلاق اليوم'}
              </button>

              <p className="text-[11px] leading-5 text-[var(--muted)]">
                بعد الإغلاق لن يمكن تسجيل حركات مالية جديدة على هذا اليوم. يجب فتح يوم العمل التالي لمتابعة التسجيل.
              </p>
            </div>
          )}

          {isClosed && (
            <div className="dokkan-card flex items-start gap-3 p-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600">
                <CheckCircle2 size={21} />
              </span>

              <div>
                <h3 className="font-extrabold text-[var(--foreground)]">
                  تم إغلاق يوم العمل
                </h3>

                <p className="mt-1 text-sm leading-6 text-[var(--muted)]">
                  تم حفظ الرصيد الفعلي وفرق المطابقة. سيتم ترحيل الرصيد الفعلي تلقائيًا عند فتح يوم العمل التالي.
                </p>

                {cashDay.closed_at && (
                  <p className="mt-2 text-xs text-[var(--muted)]">
                    وقت الإغلاق:{' '}
                    {new Date(cashDay.closed_at).toLocaleString('ar-EG')}
                  </p>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}