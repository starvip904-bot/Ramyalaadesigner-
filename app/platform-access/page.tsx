
'use client'

import { useState, type FormEvent } from 'react'
import { createClient } from '@/lib/supabase/client'
import { ShieldCheck, LockKeyhole, Mail, ArrowLeft } from 'lucide-react'

const OWNER_EMAIL = 'vivogiza90@gmail.com'

export default function PlatformAccessPage() {
  const [secret, setSecret] = useState('')
  const [token, setToken] = useState('')
  const [step, setStep] = useState<'secret' | 'otp'>('secret')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function requestOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return

    setBusy(true)
    setError('')

    try {
      const response = await fetch('/api/platform-access/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret }),
      })

      const result = await response.json()

      if (!response.ok || result.ok !== true) {
        throw new Error('تعذر التحقق من رمز دخول مالك المنصة.')
      }

      const { error: otpError } = await createClient().auth.signInWithOtp({
        email: OWNER_EMAIL,
        options: {
          shouldCreateUser: false,
        },
      })

      if (otpError) {
        throw new Error('تعذر إرسال رمز التحقق إلى بريد المالك.')
      }

      setStep('otp')
      setSecret('')
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'حدث خطأ. حاول مرة أخرى.'
      )
    } finally {
      setBusy(false)
    }
  }

  async function verifyOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return

    setBusy(true)
    setError('')

    try {
      const { error: verifyError } = await createClient().auth.verifyOtp({
        email: OWNER_EMAIL,
        token: token.trim(),
        type: 'email',
      })

      if (verifyError) {
        throw new Error('رمز التحقق غير صحيح أو انتهت صلاحيته.')
      }

      window.location.assign('/platform')
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر إتمام التحقق.'
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <main
      dir="rtl"
      className="flex min-h-screen items-center justify-center bg-[var(--background)] p-4"
    >
      <section className="w-full max-w-md rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-6 shadow-xl sm:p-9">
        <div className="mb-7 flex justify-center">
          <span className="flex size-16 items-center justify-center rounded-2xl bg-[var(--brand)] text-white">
            <ShieldCheck size={34} />
          </span>
        </div>

        <div className="mb-8 text-center">
          <p className="text-sm font-bold text-[var(--brand)]">
            DOKKAN PLATFORM
          </p>

          <h1 className="mt-3 text-2xl font-extrabold text-[var(--foreground)]">
            دخول مالك المنصة
          </h1>

          <p className="mt-3 text-sm leading-7 text-[var(--muted)]">
            هذه الصفحة مخصصة لإدارة منصة دكان، وهي منفصلة عن دخول المتاجر.
          </p>
        </div>

        {step === 'secret' ? (
          <form onSubmit={requestOtp} className="flex flex-col gap-5">
            <label className="flex flex-col gap-2 text-sm font-bold text-[var(--foreground)]">
              رمز الدخول السري للمنصة
              <div className="flex items-center gap-3 rounded-2xl border border-[var(--line)] bg-[var(--card)] px-4 py-3.5">
                <LockKeyhole size={19} className="text-[var(--muted)]" />
                <input
                  required
                  type="password"
                  autoComplete="off"
                  value={secret}
                  onChange={(event) => setSecret(event.target.value)}
                  placeholder="أدخل الرمز السري"
                  className="w-full bg-transparent text-sm outline-none"
                />
              </div>
            </label>

            <button
              type="submit"
              disabled={busy}
              className="flex items-center justify-center gap-2 rounded-2xl bg-[var(--brand)] py-4 font-extrabold text-white disabled:opacity-60"
            >
              {busy ? 'جارٍ التحقق...' : 'تحقق وأرسل رمز البريد'}
              <ArrowLeft size={18} />
            </button>
          </form>
        ) : (
          <form onSubmit={verifyOtp} className="flex flex-col gap-5">
            <div className="rounded-2xl bg-[var(--card)] p-4 text-center">
              <Mail className="mx-auto mb-2 text-[var(--brand)]" size={24} />
              <p className="text-sm font-bold text-[var(--foreground)]">
                أرسلنا رمز التحقق إلى بريد المالك
              </p>
              <p className="mt-1 text-xs text-[var(--muted)]" dir="ltr">
                {OWNER_EMAIL}
              </p>
            </div>

            <label className="flex flex-col gap-2 text-sm font-bold text-[var(--foreground)]">
              رمز التحقق من البريد
              <input
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                placeholder="أدخل رمز التحقق"
                className="rounded-2xl border border-[var(--line)] bg-[var(--card)] px-4 py-4 text-center text-lg tracking-[0.35em] outline-none"
              />
            </label>

            <button
              type="submit"
              disabled={busy}
              className="flex items-center justify-center gap-2 rounded-2xl bg-[var(--brand)] py-4 font-extrabold text-white disabled:opacity-60"
            >
              {busy ? 'جارٍ التحقق...' : 'دخول لوحة المنصة'}
              <ArrowLeft size={18} />
            </button>
          </form>
        )}

        {error && (
          <p
            role="alert"
            className="mt-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-bold leading-6 text-red-700"
          >
            {error}
          </p>
        )}

        <p className="mt-7 text-center text-xs leading-6 text-[var(--muted)]">
          دخول محمي ومخصص لمالك منصة DOKKAN فقط.
        </p>
      </section>
    </main>
  )
}
