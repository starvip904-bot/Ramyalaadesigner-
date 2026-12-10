'use client'

import { useState, type FormEvent } from 'react'
import { createMerchantStore } from '@/app/actions/onboarding'

const ALLOWED_PLANS = ['basic', 'professional', 'enterprise'] as const

type PaidPlan = (typeof ALLOWED_PLANS)[number]

export default function StoreOnboardingPage() {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (busy) return

    setBusy(true)
    setError('')

    try {
      const result = await createMerchantStore({
        name,
        phone,
      })

      if (result.error) {
        setError(result.error)
        setBusy(false)
        return
      }

      const params = new URLSearchParams(window.location.search)
      const requestedPlan = params.get('plan')

      const selectedPlan: PaidPlan | null =
        requestedPlan &&
        ALLOWED_PLANS.includes(requestedPlan as PaidPlan)
          ? (requestedPlan as PaidPlan)
          : null

      const subscriptionUrl = selectedPlan
        ? `/subscription?plan=${encodeURIComponent(selectedPlan)}`
        : '/subscription'

      const callbackUrl = `/auth/callback?next=${encodeURIComponent(
        subscriptionUrl
      )}`

      window.location.assign(callbackUrl)
    } catch {
      setError('حدث خطأ غير متوقع. حاول مرة أخرى.')
      setBusy(false)
    }
  }

  return (
    <main
      dir="rtl"
      className="flex min-h-screen items-center justify-center bg-[var(--background)] p-4"
    >
      <section className="w-full max-w-lg rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-7 shadow-[var(--shadow-card)] sm:p-12">
        <div className="flex items-center gap-3 text-[var(--navy)]">
          <div className="flex size-11 items-center justify-center rounded-xl bg-[var(--brand)] text-2xl font-extrabold text-white shadow-sm">
            د
          </div>

          <span className="text-2xl font-extrabold">
            دكان
          </span>
        </div>

        <p className="mt-10 text-sm text-[var(--muted)]">
          أهلاً بك في دكان
        </p>

        <h1 className="mt-1 text-2xl font-extrabold text-[var(--foreground)]">
          أنشئ بيانات متجرك
        </h1>

        <p className="mt-3 text-sm leading-7 text-[var(--muted)]">
          أدخل اسم متجرك لإنشاء حساب مستقل خاص بك.
          بعد إنشاء المتجر ستنتقل لاختيار باقة مدفوعة وإرسال إثبات الدفع.
          لن يتم تفعيل المتجر إلا بعد مراجعة الطلب وموافقة إدارة دكان.
        </p>

        <form onSubmit={submit} className="mt-7 space-y-5">
          <div>
            <label
              htmlFor="store-name"
              className="mb-2 block text-sm font-bold text-[var(--muted-strong)]"
            >
              اسم المتجر
            </label>

            <input
              id="store-name"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="مثال: متجر الأمل"
              required
              minLength={2}
              maxLength={120}
              disabled={busy}
              className="dokkan-input disabled:cursor-not-allowed disabled:opacity-60"
            />
          </div>

          <div>
            <label
              htmlFor="store-phone"
              className="mb-2 block text-sm font-bold text-[var(--muted-strong)]"
            >
              رقم الهاتف

              <span className="mr-2 font-normal text-[var(--placeholder)]">
                (اختياري)
              </span>
            </label>

            <input
              id="store-phone"
              type="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="أدخل رقم الهاتف"
              maxLength={40}
              disabled={busy}
              className="dokkan-input disabled:cursor-not-allowed disabled:opacity-60"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-[var(--danger-soft)] bg-[var(--danger-soft)] p-3 text-sm font-bold leading-7 text-[var(--danger)]"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || name.trim().length < 2}
            className="dokkan-primary w-full rounded-xl py-3.5 font-extrabold shadow-sm transition hover:shadow-md disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? 'جارٍ إنشاء المتجر...' : 'إنشاء المتجر والمتابعة'}
          </button>
        </form>

        <p className="mt-5 text-center text-xs leading-6 text-[var(--muted)]">
          إنشاء المتجر لا يعني تفعيله. يبدأ التفعيل بعد اختيار الباقة
          وإرسال إثبات الدفع وموافقة إدارة دكان.
        </p>
      </section>
    </main>
  )
}