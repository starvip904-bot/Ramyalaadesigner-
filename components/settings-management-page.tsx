
'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import {
  saveStoreSettingsProtected,
  type StoreSettingsInput,
} from '@/app/actions/store-settings'
import {
  setStorePinAction,
  verifyStorePinAction,
} from '@/app/actions/store-section-pin'
import type { StorePinType } from '@/lib/store-section-pin'
import ThemeToggle from '@/components/theme-toggle'
import {
  Store,
  Receipt,
  Printer,
  Percent,
  Image as ImageIcon,
  Save,
  Settings2,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Palette,
  Bell,
  Building2,
  LockKeyhole,
  ShieldCheck,
} from 'lucide-react'

type Settings = {
  address: string | null
  logo_url: string | null
  invoice_prefix: string
  next_invoice_number: number
  print_format: string
  paper_size: string
  rtl: boolean
  currency: string
  tax_enabled: boolean
  tax_rate: number | null
} | null

type SettingsTab =
  | 'store'
  | 'invoices'
  | 'tax'
  | 'appearance'
  | 'security'

const tabs: {
  id: SettingsTab
  label: string
  description: string
  icon: typeof Store
}[] = [
  {
    id: 'store',
    label: 'بيانات المتجر',
    description: 'العنوان والشعار',
    icon: Store,
  },
  {
    id: 'invoices',
    label: 'الفواتير والطباعة',
    description: 'الترقيم وحجم الورق',
    icon: Receipt,
  },
  {
    id: 'tax',
    label: 'الضرائب',
    description: 'نسبة الضريبة واتجاه الفاتورة',
    icon: Percent,
  },
  {
    id: 'appearance',
    label: 'المظهر والإشعارات',
    description: 'شكل التطبيق والتنبيهات',
    icon: Palette,
  },
  {
    id: 'security',
    label: 'الأمان وPIN',
    description: 'رموز حماية المتجر',
    icon: LockKeyhole,
  },
]

export default function SettingsManagementPage({
  storeId,
  initial,
}: {
  storeId: string
  initial: Settings
}) {
  const router = useRouter()

  const [activeTab, setActiveTab] = useState<SettingsTab>('store')
  const [saved, setSaved] = useState(initial)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)

  const [ownerPin, setOwnerPin] = useState('')
  const [ownerPinConfirm, setOwnerPinConfirm] = useState('')
  const [inventoryPin, setInventoryPin] = useState('')
  const [inventoryPinConfirm, setInventoryPinConfirm] = useState('')
  const [savingPinType, setSavingPinType] = useState<StorePinType | null>(null)

  // بيانات الحفظ تظل محفوظة في الواجهة أثناء طلب PIN المالك.
  const [pendingSettings, setPendingSettings] =
    useState<StoreSettingsInput | null>(null)
  const [showOwnerPinPrompt, setShowOwnerPinPrompt] = useState(false)
  const [ownerPinForSave, setOwnerPinForSave] = useState('')

  function updateSavedSettings(next: StoreSettingsInput) {
    setSaved({
      address: next.address ?? null,
      logo_url: next.logoUrl ?? null,
      invoice_prefix: next.invoicePrefix,
      next_invoice_number: next.nextInvoiceNumber,
      print_format: next.printFormat,
      paper_size: next.paperSize,
      rtl: next.rtl,
      currency: next.currency,
      tax_enabled: next.taxEnabled,
      tax_rate: next.taxRate ?? null,
    })

    setPendingSettings(null)
    setShowOwnerPinPrompt(false)
    setOwnerPinForSave('')
    setError('')
    setSuccess('تم حفظ إعدادات المتجر بنجاح.')
    router.refresh()
  }

  function handleSaveError(err: unknown) {
    const message = err instanceof Error ? err.message : ''

    if (message === 'STORE_PIN_REQUIRED') {
      setShowOwnerPinPrompt(true)
      setError('أدخل PIN المالك لتأكيد حفظ إعدادات المتجر.')
    } else if (message === 'STORE_ROLE_DENIED') {
      setError('تعديل إعدادات المتجر متاح لمالك المتجر فقط.')
    } else if (message === 'STORE_ACCESS_DENIED') {
      setError('لا يمكن تعديل إعدادات متجر آخر.')
    } else if (message === 'INVALID_TAX_RATE') {
      setError('نسبة الضريبة يجب أن تكون من 0 إلى 100.')
    } else {
      setError('تعذر حفظ الإعدادات. حاول مرة أخرى.')
    }
  }

  async function savePin(pinType: StorePinType) {
    if (savingPinType) return

    const pin = pinType === 'owner' ? ownerPin : inventoryPin
    const confirmPin =
      pinType === 'owner' ? ownerPinConfirm : inventoryPinConfirm

    setError('')
    setSuccess('')

    if (!/^\d{4,8}$/.test(pin)) {
      setError('يجب أن يتكون PIN من 4 إلى 8 أرقام.')
      return
    }

    if (pin !== confirmPin) {
      setError('رمز PIN وتأكيد الرمز غير متطابقين.')
      return
    }

    setSavingPinType(pinType)

    try {
      const result = await setStorePinAction(pin, pinType)

      if (!result.success) {
        setError(result.message || 'تعذر حفظ رمز الحماية.')
        return
      }

      if (pinType === 'owner') {
        setOwnerPin('')
        setOwnerPinConfirm('')
      } else {
        setInventoryPin('')
        setInventoryPinConfirm('')
      }

      setSuccess(result.message)
      router.refresh()
    } catch {
      setError('حدث خطأ أثناء حفظ رمز الحماية. حاول مرة أخرى.')
    } finally {
      setSavingPinType(null)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (busy || activeTab === 'security') return

    const form = new FormData(event.currentTarget)

    const invoicePrefix = String(
      form.get('invoicePrefix') ?? ''
    ).trim()

    const nextInvoiceNumber = Number(
      form.get('nextInvoiceNumber') ?? 0
    )

    const taxEnabled = form.get('taxEnabled') === 'on'
    const taxRateValue = String(form.get('taxRate') ?? '').trim()
    const taxRate = taxRateValue === '' ? null : Number(taxRateValue)

    if (!invoicePrefix) {
      setActiveTab('invoices')
      setError('أدخل بادئة الفاتورة أولاً.')
      setSuccess('')
      return
    }

    if (
      !Number.isSafeInteger(nextInvoiceNumber) ||
      nextInvoiceNumber < 1
    ) {
      setActiveTab('invoices')
      setError('رقم الفاتورة التالي يجب أن يكون رقمًا صحيحًا أكبر من صفر.')
      setSuccess('')
      return
    }

    if (
      taxEnabled &&
      (taxRate === null ||
        !Number.isFinite(taxRate) ||
        taxRate < 0 ||
        taxRate > 100)
    ) {
      setActiveTab('tax')
      setError('أدخل نسبة ضريبة صحيحة من 0 إلى 100.')
      setSuccess('')
      return
    }

    if (
      taxRate !== null &&
      (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100)
    ) {
      setActiveTab('tax')
      setError('نسبة الضريبة يجب أن تكون من 0 إلى 100.')
      setSuccess('')
      return
    }

    const next: StoreSettingsInput = {
      storeId,
      address: String(form.get('address') ?? '').trim(),
      logoUrl: String(form.get('logoUrl') ?? '').trim(),
      invoicePrefix,
      nextInvoiceNumber,
      printFormat: String(form.get('printFormat') ?? 'thermal'),
      paperSize: String(form.get('paperSize') ?? '80mm'),
      rtl: form.get('rtl') === 'on',
      currency: 'EGP',
      taxEnabled,
      taxRate,
    }

    setBusy(true)
    setError('')
    setSuccess('')

    try {
      await saveStoreSettingsProtected(next)
      updateSavedSettings(next)
    } catch (err) {
      if (err instanceof Error && err.message === 'STORE_PIN_REQUIRED') {
        setPendingSettings(next)
        setShowOwnerPinPrompt(true)
        setError('أدخل PIN المالك لتأكيد حفظ إعدادات المتجر.')
      } else {
        handleSaveError(err)
      }
    } finally {
      setBusy(false)
    }
  }

  async function verifyPinAndSave() {
    if (busy) return

    if (!/^\d{4,8}$/.test(ownerPinForSave)) {
      setError('أدخل PIN المالك المكوّن من 4 إلى 8 أرقام.')
      return
    }

    if (!pendingSettings) {
      setShowOwnerPinPrompt(false)
      setError('لم يتم العثور على بيانات الحفظ. اضغط حفظ إعدادات المتجر مرة أخرى.')
      return
    }

    setBusy(true)
    setError('')
    setSuccess('')

    try {
      const verification = await verifyStorePinAction(
        ownerPinForSave,
        'owner'
      )

      if (!verification.success) {
        setError(
          verification.message || 'رمز PIN غير صحيح. حاول مرة أخرى.'
        )
        setOwnerPinForSave('')
        return
      }

      // بعد نجاح التحقق، نعيد عملية الحفظ بنفس البيانات دون طلب إعادة إدخالها.
      await saveStoreSettingsProtected(pendingSettings)
      updateSavedSettings(pendingSettings)
    } catch (err) {
      handleSaveError(err)
    } finally {
      setBusy(false)
    }
  }

  const inputClass = 'dokkan-input'
  const labelClass = 'dokkan-label mb-2'

  function changeTab(tab: SettingsTab) {
    setActiveTab(tab)
    setError('')
    setSuccess('')
  }

  const panelClass = 'dokkan-panel overflow-hidden'
  const panelHeaderClass =
    'flex items-center gap-3 border-b border-[var(--line)] bg-[var(--surface-secondary)] p-4 sm:p-5'
  const iconBoxClass =
    'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand)]'

  return (
    <section className="space-y-5 sm:space-y-6" dir="rtl">
      <header className="dokkan-panel overflow-hidden p-4 sm:p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--brand)] text-white shadow-sm">
            <Settings2 size={25} />
          </div>
          <div className="min-w-0">
            <h2 className="text-xl font-extrabold text-[var(--foreground)] sm:text-2xl">
              إعدادات المتجر
            </h2>
            <p className="mt-1 text-xs leading-6 text-[var(--muted)] sm:text-sm">
              إدارة إعدادات المتجر والفواتير والمظهر والأمان من مكان واحد
            </p>
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface-secondary)] p-3 text-xs leading-6 text-[var(--muted-strong)]">
          <Building2 size={17} className="mt-0.5 shrink-0 text-[var(--brand)]" />
          <p>
            هذه الإعدادات تخص المتجر الحالي فقط. حفظ الإعدادات الحساسة يتطلب
            صلاحية المالك وجلسة PIN المالك.
          </p>
        </div>
      </header>

      <nav
        aria-label="أقسام إعدادات المتجر"
        className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon
          const active = activeTab === tab.id

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => changeTab(tab.id)}
              aria-pressed={active}
              className={`flex min-h-[96px] flex-col items-start justify-center gap-2 rounded-2xl border p-3 text-right transition sm:p-4 ${
                active
                  ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)] shadow-sm'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted-strong)] hover:bg-[var(--surface-hover)]'
              }`}
            >
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                  active
                    ? 'bg-[var(--brand)] text-white'
                    : 'bg-[var(--surface-secondary)] text-[var(--muted)]'
                }`}
              >
                <Icon size={19} />
              </span>
              <span>
                <span className="block text-xs font-extrabold sm:text-sm">
                  {tab.label}
                </span>
                <span className="mt-1 block text-[10px] leading-4 text-[var(--muted)] sm:text-xs">
                  {tab.description}
                </span>
              </span>
            </button>
          )
        })}
      </nav>

      {error && (
        <div
          role="alert"
          className="dokkan-status-danger flex items-start gap-2 p-3 text-sm font-bold leading-6"
        >
          <AlertCircle size={19} className="mt-0.5 shrink-0" />
          <span className="min-w-0 flex-1 break-words">{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            aria-label="إغلاق التنبيه"
            className="rounded-lg px-2 hover:bg-[var(--danger-soft)]"
          >
            ×
          </button>
        </div>
      )}

      {success && (
        <div
          role="status"
          className="dokkan-status-success flex items-center gap-2 p-3 text-sm font-bold"
        >
          <CheckCircle2 size={19} className="shrink-0" />
          {success}
        </div>
      )}

      {showOwnerPinPrompt && (
        <section className="dokkan-panel space-y-4 border border-[var(--brand)] p-4 sm:p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand)]">
              <LockKeyhole size={22} />
            </div>
            <div>
              <h3 className="font-extrabold text-[var(--foreground)]">
                تأكيد PIN المالك
              </h3>
              <p className="mt-1 text-xs leading-6 text-[var(--muted)]">
                أدخل رمز المالك للتحقق من هويتك وإكمال حفظ الإعدادات.
              </p>
            </div>
          </div>

          <label className="block max-w-md">
            <span className={`${labelClass} block`}>PIN المالك</span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              maxLength={8}
              value={ownerPinForSave}
              onChange={(event) => {
                setOwnerPinForSave(
                  event.target.value.replace(/\D/g, '').slice(0, 8)
                )
                setError('')
              }}
              placeholder="أدخل من 4 إلى 8 أرقام"
              className={inputClass}
              dir="ltr"
              disabled={busy}
              autoFocus
            />
          </label>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={verifyPinAndSave}
              disabled={busy || ownerPinForSave.length < 4}
              className="dokkan-primary flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-extrabold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? (
                <>
                  <RefreshCw size={17} className="animate-spin" />
                  جارٍ التحقق والحفظ...
                </>
              ) : (
                <>
                  <ShieldCheck size={17} />
                  تحقق وأكمل الحفظ
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setShowOwnerPinPrompt(false)
                setPendingSettings(null)
                setOwnerPinForSave('')
                setError('')
              }}
              disabled={busy}
              className="min-h-11 rounded-xl border border-[var(--line)] px-5 py-3 text-sm font-bold text-[var(--muted-strong)] disabled:opacity-50"
            >
              إلغاء
            </button>
          </div>

          <p className="text-xs leading-6 text-[var(--muted)]">
            إذا لم تكن قد أنشأت PIN المالك من قبل، افتح تبويب الأمان وPIN
            وأنشئ الرمز أولاً.
          </p>
        </section>
      )}

      <form onSubmit={submit} className="space-y-4">
        <section hidden={activeTab !== 'store'} className={panelClass}>
          <div className={panelHeaderClass}>
            <div className={iconBoxClass}><Store size={21} /></div>
            <div>
              <h3 className="font-extrabold text-[var(--foreground)]">بيانات المتجر</h3>
              <p className="mt-1 text-xs text-[var(--muted)]">
                المعلومات الأساسية التي تظهر في بيانات المتجر
              </p>
            </div>
          </div>

          <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
            <label className="min-w-0">
              <span className={`${labelClass} block`}>عنوان المتجر</span>
              <input
                name="address"
                defaultValue={saved?.address ?? ''}
                placeholder="اكتب عنوان المتجر"
                className={inputClass}
              />
            </label>

            <label className="min-w-0">
              <span className={`${labelClass} flex items-center gap-2`}>
                <ImageIcon size={16} />
                رابط شعار المتجر
              </span>
              <input
                name="logoUrl"
                type="url"
                defaultValue={saved?.logo_url ?? ''}
                placeholder="https://example.com/logo.png"
                className={inputClass}
                dir="ltr"
              />
              <span className="mt-1 block text-xs text-[var(--muted)]">
                اختياري — أدخل رابط صورة مباشرًا للشعار
              </span>
            </label>
          </div>
        </section>

        <section hidden={activeTab !== 'invoices'} className="space-y-4">
          <section className={panelClass}>
            <div className={panelHeaderClass}>
              <div className={iconBoxClass}><Receipt size={21} /></div>
              <div>
                <h3 className="font-extrabold text-[var(--foreground)]">إعدادات الفواتير</h3>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  التحكم في ترقيم الفواتير وطريقة عرضها
                </p>
              </div>
            </div>

            <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
              <label className="min-w-0">
                <span className={`${labelClass} block`}>بادئة الفاتورة</span>
                <input
                  required
                  name="invoicePrefix"
                  defaultValue={saved?.invoice_prefix ?? 'INV'}
                  placeholder="مثال: INV"
                  className={inputClass}
                  dir="ltr"
                />
                <span className="mt-1 block text-xs text-[var(--muted)]">
                  النص الذي يسبق رقم الفاتورة
                </span>
              </label>

              <label className="min-w-0">
                <span className={`${labelClass} block`}>رقم الفاتورة التالي</span>
                <input
                  required
                  min="1"
                  step="1"
                  type="number"
                  name="nextInvoiceNumber"
                  defaultValue={saved?.next_invoice_number ?? 1}
                  placeholder="1"
                  className={inputClass}
                  dir="ltr"
                />
                <span className="mt-1 block text-xs text-[var(--muted)]">
                  يجب أن يكون رقمًا صحيحًا أكبر من صفر
                </span>
              </label>
            </div>
          </section>

          <section className={panelClass}>
            <div className={panelHeaderClass}>
              <div className={iconBoxClass}><Printer size={21} /></div>
              <div>
                <h3 className="font-extrabold text-[var(--foreground)]">إعدادات الطباعة</h3>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  اختر تنسيق الطباعة وحجم الورق
                </p>
              </div>
            </div>

            <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
              <label className="min-w-0">
                <span className={`${labelClass} block`}>تنسيق الطباعة</span>
                <select
                  name="printFormat"
                  defaultValue={saved?.print_format ?? 'thermal'}
                  className={inputClass}
                >
                  <option value="thermal">طباعة حرارية</option>
                  <option value="a4">طباعة A4</option>
                </select>
              </label>

              <label className="min-w-0">
                <span className={`${labelClass} block`}>حجم الورق</span>
                <select
                  name="paperSize"
                  defaultValue={saved?.paper_size ?? '80mm'}
                  className={inputClass}
                >
                  <option value="58mm">58mm</option>
                  <option value="80mm">80mm</option>
                  <option value="a4">A4</option>
                </select>
              </label>
            </div>
          </section>
        </section>

        <section hidden={activeTab !== 'tax'} className={panelClass}>
          <div className={panelHeaderClass}>
            <div className={iconBoxClass}><Percent size={21} /></div>
            <div>
              <h3 className="font-extrabold text-[var(--foreground)]">
                إعدادات الضرائب والفاتورة
              </h3>
              <p className="mt-1 text-xs text-[var(--muted)]">
                إعدادات اختيارية خاصة بالفواتير
              </p>
            </div>
          </div>

          <div className="space-y-4 p-4 sm:p-5">
            <label className="dokkan-surface flex cursor-pointer items-start gap-3 p-3 transition hover:border-[var(--brand)]">
              <input
                type="checkbox"
                name="rtl"
                defaultChecked={saved?.rtl ?? true}
                className="mt-1 h-4 w-4 accent-[var(--brand)]"
              />
              <span>
                <span className="block text-sm font-bold text-[var(--foreground)]">
                  اتجاه الكتابة من اليمين إلى اليسار
                </span>
                <span className="mt-1 block text-xs leading-5 text-[var(--muted)]">
                  استخدام اتجاه RTL في عرض الواجهة والفاتورة
                </span>
              </span>
            </label>

            <label className="dokkan-surface flex cursor-pointer items-start gap-3 p-3 transition hover:border-[var(--brand)]">
              <input
                type="checkbox"
                name="taxEnabled"
                defaultChecked={saved?.tax_enabled ?? false}
                className="mt-1 h-4 w-4 accent-[var(--brand)]"
              />
              <span>
                <span className="block text-sm font-bold text-[var(--foreground)]">
                  تفعيل الضريبة
                </span>
                <span className="mt-1 block text-xs leading-5 text-[var(--muted)]">
                  تفعيل خيار الضريبة في إعدادات المتجر
                </span>
              </span>
            </label>

            <label className="block max-w-sm">
              <span className={`${labelClass} block`}>نسبة الضريبة (%)</span>
              <input
                name="taxRate"
                type="number"
                min="0"
                max="100"
                step="0.01"
                defaultValue={saved?.tax_rate ?? ''}
                placeholder="مثال: 14"
                className={inputClass}
                dir="ltr"
              />
              <span className="mt-1 block text-xs text-[var(--muted)]">
                عند تفعيل الضريبة يجب إدخال نسبة من 0 إلى 100
              </span>
            </label>
          </div>
        </section>

        <section hidden={activeTab !== 'appearance'} className="space-y-4">
          <section className={panelClass}>
            <div className={panelHeaderClass}>
              <div className={iconBoxClass}><Palette size={21} /></div>
              <div>
                <h3 className="font-extrabold text-[var(--foreground)]">مظهر التطبيق</h3>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  اختر طريقة عرض دكان
                </p>
              </div>
            </div>

            <div className="space-y-3 p-4 sm:p-5">
              <p className="text-sm leading-6 text-[var(--muted-strong)]">
                يمكنك اختيار المظهر التلقائي حسب إعدادات الجهاز،
                أو استخدام الوضع الفاتح أو الداكن.
              </p>
              <div className="inline-flex max-w-full rounded-xl border border-[var(--line)] bg-[var(--surface-secondary)] p-2">
                <ThemeToggle />
              </div>
            </div>
          </section>

          <section className={panelClass}>
            <div className={panelHeaderClass}>
              <div className={iconBoxClass}><Bell size={21} /></div>
              <div>
                <h3 className="font-extrabold text-[var(--foreground)]">تفضيلات الإشعارات</h3>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  إدارة التنبيهات التي تصلك من التطبيق
                </p>
              </div>
            </div>

            <div className="p-4 sm:p-5">
              <div className="dokkan-status-warning p-3">
                <p className="text-sm font-bold">إعدادات الإشعارات قيد التجهيز</p>
                <p className="mt-2 text-xs leading-6">
                  نظام الإشعارات يحتاج إلى ربط تفضيلات المستخدم بخدمة إرسال
                  التنبيهات. لم يتم تفعيل خيارات وهمية أو حفظ تفضيلات غير مرتبطة بالنظام.
                </p>
              </div>
            </div>
          </section>
        </section>

        <section hidden={activeTab !== 'security'} className="space-y-4">
          <div className="dokkan-status-info p-3 text-sm leading-7">
            <p className="font-extrabold">حماية مستقلة لكل نوع</p>
            <p className="mt-1">
              PIN المالك يحمي البيانات والإجراءات الإدارية والمالية.
              وPIN المخزون يحمي المنتجات والمخزون والجرد والتحويلات.
              يمكنك استخدام رمز مختلف لكل نوع.
            </p>
            <p className="mt-1">
              كل جلسة حماية تستمر حتى 8 ساعات، وتنتهي عند تسجيل الخروج
              أو تغيير الرمز الخاص بها.
            </p>
          </div>

          <section className={panelClass}>
            <div className={panelHeaderClass}>
              <div className={iconBoxClass}><LockKeyhole size={21} /></div>
              <div>
                <h3 className="font-extrabold text-[var(--foreground)]">PIN المالك</h3>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  حماية التقارير والبيانات المالية والإدارية
                </p>
              </div>
            </div>

            <div className="space-y-4 p-4 sm:p-5">
              <label className="block max-w-md">
                <span className={`${labelClass} block`}>رمز PIN المالك الجديد</span>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={8}
                  value={ownerPin}
                  onChange={(event) =>
                    setOwnerPin(event.target.value.replace(/\D/g, '').slice(0, 8))
                  }
                  placeholder="أدخل من 4 إلى 8 أرقام"
                  className={inputClass}
                  dir="ltr"
                />
              </label>

              <label className="block max-w-md">
                <span className={`${labelClass} block`}>تأكيد PIN المالك</span>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={8}
                  value={ownerPinConfirm}
                  onChange={(event) =>
                    setOwnerPinConfirm(event.target.value.replace(/\D/g, '').slice(0, 8))
                  }
                  placeholder="أعد إدخال الرمز"
                  className={inputClass}
                  dir="ltr"
                />
              </label>

              <button
                type="button"
                disabled={savingPinType !== null}
                onClick={() => savePin('owner')}
                className="dokkan-primary flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-extrabold disabled:cursor-not-allowed disabled:opacity-60"
              >
                {savingPinType === 'owner' ? (
                  <>
                    <RefreshCw size={17} className="animate-spin" />
                    جارٍ حفظ PIN المالك...
                  </>
                ) : (
                  <>
                    <ShieldCheck size={17} />
                    حفظ PIN المالك
                  </>
                )}
              </button>
            </div>
          </section>

          <section className={panelClass}>
            <div className={panelHeaderClass}>
              <div className={iconBoxClass}><ShieldCheck size={21} /></div>
              <div>
                <h3 className="font-extrabold text-[var(--foreground)]">PIN المخزون</h3>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  حماية المنتجات والكميات وحركات المخزون
                </p>
              </div>
            </div>

            <div className="space-y-4 p-4 sm:p-5">
              <label className="block max-w-md">
                <span className={`${labelClass} block`}>رمز PIN المخزون الجديد</span>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={8}
                  value={inventoryPin}
                  onChange={(event) =>
                    setInventoryPin(event.target.value.replace(/\D/g, '').slice(0, 8))
                  }
                  placeholder="أدخل من 4 إلى 8 أرقام"
                  className={inputClass}
                  dir="ltr"
                />
              </label>

              <label className="block max-w-md">
                <span className={`${labelClass} block`}>تأكيد PIN المخزون</span>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={8}
                  value={inventoryPinConfirm}
                  onChange={(event) =>
                    setInventoryPinConfirm(event.target.value.replace(/\D/g, '').slice(0, 8))
                  }
                  placeholder="أعد إدخال الرمز"
                  className={inputClass}
                  dir="ltr"
                />
              </label>

              <button
                type="button"
                disabled={savingPinType !== null}
                onClick={() => savePin('inventory')}
                className="dokkan-primary flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-extrabold disabled:cursor-not-allowed disabled:opacity-60"
              >
                {savingPinType === 'inventory' ? (
                  <>
                    <RefreshCw size={17} className="animate-spin" />
                    جارٍ حفظ PIN المخزون...
                  </>
                ) : (
                  <>
                    <ShieldCheck size={17} />
                    حفظ PIN المخزون
                  </>
                )}
              </button>
            </div>
          </section>

          <div className="dokkan-status-warning p-3 text-xs leading-6">
            <p className="font-extrabold">تنبيه أمني</p>
            <p className="mt-1">
              تغيير أي رمز يلغي جلسات الحماية الخاصة بهذا الرمز فقط.
              لا تعرض الشاشة الرموز المحفوظة ولا تسترجعها.
              تغيير PIN متاح لمالك المتجر فقط.
            </p>
          </div>
        </section>

        {activeTab !== 'security' && (
          <div className="sticky bottom-2 z-10 rounded-2xl border border-[var(--line)] bg-[var(--surface)]/95 p-3 shadow-lg backdrop-blur sm:static sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none">
            <button
              type="submit"
              disabled={busy}
              className="dokkan-primary flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-extrabold shadow-sm disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:min-w-48"
            >
              {busy ? (
                <>
                  <RefreshCw size={18} className="animate-spin" />
                  جارٍ الحفظ...
                </>
              ) : (
                <>
                  <Save size={18} />
                  حفظ إعدادات المتجر
                </>
              )}
            </button>
          </div>
        )}
      </form>
    </section>
  )
}
