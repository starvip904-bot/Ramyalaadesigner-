
'use client'

import { useState, type ChangeEvent, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'

import { createSubscriptionUpgradeDraftAction } from '@/app/actions/subscription-upgrades'
import { uploadSubscriptionProofAndSubmitAction } from '@/app/actions/subscription-requests'

const MAX_FILE_SIZE = 5 * 1024 * 1024

const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const

type CatalogPlan = {
  name?: unknown
}

type SubscriptionCatalog = {
  currencyLabel?: string
  plans: Record<string, unknown>
}

type ExistingUpgradeRequest = {
  id: string
  status: 'draft' | 'pending'
  proof_mime_type: string | null
  billing_cycle: string | null
  current_plan_code: string | null
  target_plan_price_egp: number | string | null
  upgrade_credit_egp: number | string | null
  amount_due_egp: number | string | null
} | null

type Calculation = {
  targetPlanPriceEgp: number
  upgradeCreditEgp: number
  amountDueEgp: number
  billingCycle: string
}

function getPlanName(
  code: string,
  catalog: SubscriptionCatalog
) {
  const plan = catalog.plans[code] as CatalogPlan | undefined

  return typeof plan?.name === 'string'
    ? plan.name
    : code
}

function formatMoney(value: number, currencyLabel: string) {
  return `${value.toLocaleString('ar-EG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currencyLabel}`
}

function getErrorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'حدث خطأ أثناء تجهيز طلب الترقية.'
}

function toValidAmount(value: number | string | null) {
  if (value === null) return null

  const amount = Number(value)

  return Number.isFinite(amount) && amount >= 0
    ? amount
    : null
}

export default function SubscriptionUpgradeManager({
  currentPlanCode,
  catalog,
  existingRequest,
}: {
  currentPlanCode: string
  catalog: SubscriptionCatalog
  existingRequest: ExistingUpgradeRequest
}) {
  const router = useRouter()

  const currencyLabel = catalog.currencyLabel ?? 'جنيه'
  const targetPlanCode = 'professional'

  const [file, setFile] = useState<File | null>(null)

  const [requestId, setRequestId] = useState<string | null>(
    existingRequest?.status === 'draft'
      ? existingRequest.id
      : null
  )

  const [calculation, setCalculation] = useState<Calculation | null>(
    existingRequest?.status === 'draft'
      ? {
          targetPlanPriceEgp:
            toValidAmount(existingRequest.target_plan_price_egp) ?? 0,
          upgradeCreditEgp:
            toValidAmount(existingRequest.upgrade_credit_egp) ?? 0,
          amountDueEgp:
            toValidAmount(existingRequest.amount_due_egp) ?? 0,
          billingCycle: existingRequest.billing_cycle ?? 'monthly',
        }
      : null
  )

  const [busy, setBusy] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [successMessage, setSuccessMessage] = useState('')

  const isPending = existingRequest?.status === 'pending'

  const expectedMimeType =
    existingRequest?.status === 'draft'
      ? existingRequest.proof_mime_type
      : null

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    setErrorMessage('')
    setSuccessMessage('')

    const selectedFile = event.target.files?.[0] ?? null

    if (!selectedFile) {
      setFile(null)
      return
    }

    if (
      !ALLOWED_MIME_TYPES.includes(
        selectedFile.type as (typeof ALLOWED_MIME_TYPES)[number]
      )
    ) {
      setFile(null)
      event.target.value = ''
      setErrorMessage('اختر صورة JPG أو PNG أو WEBP أو ملف PDF.')
      return
    }

    if (selectedFile.size < 1 || selectedFile.size > MAX_FILE_SIZE) {
      setFile(null)
      event.target.value = ''
      setErrorMessage('حجم الملف يجب أن يكون أكبر من صفر وألا يتجاوز 5 ميجابايت.')
      return
    }

    if (
      expectedMimeType &&
      selectedFile.type !== expectedMimeType
    ) {
      setFile(null)
      event.target.value = ''
      setErrorMessage('يجب اختيار نفس نوع الملف المسجل في مسودة الترقية.')
      return
    }

    setFile(selectedFile)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    setErrorMessage('')
    setSuccessMessage('')

    if (isPending) {
      setErrorMessage('طلب الترقية قيد مراجعة الإدارة بالفعل.')
      return
    }

    if (!file) {
      setErrorMessage('اختر إثبات دفع فرق الترقية أولًا.')
      return
    }

    setBusy(true)

    try {
      let activeRequestId = requestId ?? ''

      if (!activeRequestId) {
        const draft = await createSubscriptionUpgradeDraftAction({
          targetPlanCode,
          proofMimeType: file.type,
        })

        if (!draft.requestId) {
          throw new Error('تعذر الحصول على رقم طلب الترقية.')
        }

        activeRequestId = draft.requestId

        setRequestId(draft.requestId)

        setCalculation({
          targetPlanPriceEgp: draft.targetPlanPriceEgp,
          upgradeCreditEgp: draft.upgradeCreditEgp,
          amountDueEgp: draft.amountDueEgp,
          billingCycle: draft.billingCycle,
        })
      }

      await uploadSubscriptionProofAndSubmitAction(
        activeRequestId,
        file
      )

      setSuccessMessage(
        'تم إرسال طلب الترقية وإثبات الدفع للمراجعة. ستظل خطتك الحالية فعالة حتى اعتماد الإدارة.'
      )

      setFile(null)
      setRequestId(null)

      router.refresh()
    } catch (error) {
      setErrorMessage(getErrorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  if (currentPlanCode !== 'basic') {
    return null
  }

  if (isPending) {
    return (
      <section
        className="rounded-[1.5rem] border border-amber-200 bg-white p-5 shadow-sm md:p-7"
        dir="rtl"
      >
        <span className="inline-flex rounded-full bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800">
          طلب قيد المراجعة
        </span>

        <h2 className="mt-3 text-xl font-extrabold text-slate-950">
          طلب الترقية إلى {getPlanName(targetPlanCode, catalog)}
        </h2>

        <p className="mt-3 text-sm leading-7 text-slate-600">
          تم إرسال طلب الترقية بنجاح، وهو الآن قيد مراجعة مالك المنصة.
          ستظل خطة Basic فعالة حتى اعتماد الطلب.
        </p>

        <p className="mt-4 break-all rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
          رقم الطلب: {existingRequest.id}
        </p>
      </section>
    )
  }

  return (
    <section
      className="rounded-[1.5rem] border border-slate-200 bg-white p-5 shadow-sm md:p-7"
      dir="rtl"
    >
      <div>
        <span className="inline-flex rounded-full bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700">
          ترقية الخطة
        </span>

        <h2 className="mt-3 text-xl font-extrabold text-slate-950">
          الترقية إلى {getPlanName(targetPlanCode, catalog)}
        </h2>

        <p className="mt-2 text-sm leading-7 text-slate-500">
          احصل على حساب فرق الترقية بعد خصم القيمة المتبقية من اشتراكك الحالي.
          تتم عملية الحساب داخل قاعدة البيانات وفق بيانات الاشتراك وسعر الخطة المعتمد.
        </p>
      </div>

      <div className="mt-5 rounded-2xl bg-slate-50 p-4">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-slate-600">
            خطتك الحالية
          </span>

          <strong className="text-sm text-slate-950">
            {getPlanName(currentPlanCode, catalog)}
          </strong>
        </div>

        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-sm text-slate-600">
            الخطة الجديدة
          </span>

          <strong className="text-sm text-blue-700">
            {getPlanName(targetPlanCode, catalog)}
          </strong>
        </div>
      </div>

      {calculation && (
        <div className="mt-5 rounded-2xl border border-blue-100 bg-blue-50 p-4">
          <h3 className="font-extrabold text-blue-950">
            تفاصيل حساب الترقية
          </h3>

          <div className="mt-4 flex flex-col gap-3 text-sm">
            <div className="flex justify-between gap-3">
              <span className="text-slate-600">
                سعر الخطة الجديدة
              </span>

              <strong className="text-slate-950">
                {formatMoney(
                  calculation.targetPlanPriceEgp,
                  currencyLabel
                )}
              </strong>
            </div>

            <div className="flex justify-between gap-3">
              <span className="text-slate-600">
                رصيد المدة المتبقية
              </span>

              <strong className="text-emerald-700">
                - {formatMoney(
                  calculation.upgradeCreditEgp,
                  currencyLabel
                )}
              </strong>
            </div>

            <div className="border-t border-blue-200 pt-3">
              <div className="flex items-center justify-between gap-3">
                <span className="font-extrabold text-slate-800">
                  المبلغ المطلوب للترقية
                </span>

                <strong className="text-lg font-extrabold text-blue-800">
                  {formatMoney(
                    calculation.amountDueEgp,
                    currencyLabel
                  )}
                </strong>
              </div>
            </div>

            <p className="text-xs text-slate-600">
              دورة الاشتراك: شهري
            </p>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-5">
        <label className="flex flex-col gap-2">
          <span className="text-sm font-bold text-slate-800">
            إثبات دفع فرق الترقية
          </span>

          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            required
            disabled={busy}
            onChange={handleFileChange}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm file:ml-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:font-bold file:text-blue-700 disabled:bg-slate-100"
          />

          <span className="text-xs leading-6 text-slate-500">
            JPG أو PNG أو WEBP أو PDF، بحد أقصى 5 ميجابايت.
          </span>
        </label>

        {file && (
          <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
            الملف المختار: <strong>{file.name}</strong>
          </p>
        )}

        {requestId && (
          <p className="rounded-xl bg-amber-50 p-3 text-sm leading-6 text-amber-800">
            توجد مسودة محفوظة لطلب الترقية.
            <strong className="mt-1 block break-all">
              رقم الطلب: {requestId}
            </strong>
            يمكنك إعادة المحاولة باستخدام نفس المسودة.
          </p>
        )}

        {errorMessage && (
          <p
            role="alert"
            className="rounded-xl bg-red-50 p-3 text-sm leading-6 text-red-700"
          >
            {errorMessage}
          </p>
        )}

        {successMessage && (
          <p
            role="status"
            className="rounded-xl bg-emerald-50 p-3 text-sm leading-6 text-emerald-700"
          >
            {successMessage}
          </p>
        )}

        <button
          type="submit"
          disabled={busy || !file}
          className="rounded-xl bg-blue-600 px-5 py-3.5 text-sm font-extrabold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy
            ? 'جارٍ تجهيز وإرسال طلب الترقية...'
            : requestId
              ? 'إعادة محاولة إرسال إثبات الدفع'
              : 'حساب الترقية وإرسال الطلب'}
        </button>

        <p className="text-xs leading-6 text-slate-500">
          لن تتغير خطتك الحالية بمجرد إرسال الطلب. يتم تطبيق الترقية بعد مراجعة الإثبات واعتماد مالك المنصة.
        </p>
      </form>
    </section>
  )
}
