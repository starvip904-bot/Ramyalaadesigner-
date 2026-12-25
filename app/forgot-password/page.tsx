
'use client'

import Link from 'next/link'
import { type FormEvent, useState } from 'react'
import {
  ArrowRight,
  LockKeyhole,
  Mail,
  Store,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (busy) return

    setBusy(true)
    setError('')
    setMessage('')

    try {
      const supabase = createClient()

      // Keep the existing callback flow for Preview and Production.
      const redirectTo =
        `${window.location.origin}/auth/callback?next=/reset-password`

      const { error: resetError } =
        await supabase.auth.resetPasswordForEmail(
          email.trim(),
          { redirectTo }
        )

      if (resetError) {
        throw resetError
      }

      setMessage(
        'إذا كان البريد مسجلًا، ستصلك رسالة لاستعادة كلمة المرور. راجع بريدك الإلكتروني.'
      )
    } catch (err) {
      console.error('Password recovery request failed:', err)

      setError(
        'تعذر إرسال رسالة الاستعادة. حاول مرة أخرى بعد قليل.'
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <main
      dir="rtl"
      className="flex min-h-screen items-center justify-center bg-[#F5F7FA] p-4 sm:p-6"
    >
      <section className="w-full max-w-5xl overflow-hidden rounded-[2rem] border border-[#E1E8EE] bg-white shadow-[0_20px_60px_rgba(20,43,69,0.10)] md:grid md:min-h-[560px] md:grid-cols-2">

        {/* Brand panel */}
        <div className="relative hidden overflow-hidden bg-[#142B45] p-10 text-white md:flex md:flex-col md:justify-between lg:p-14">
          <div className="pointer-events-none absolute -left-24 -top-24 size-80 rounded-full bg-[#159B9B]/20 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-28 -right-20 size-80 rounded-full bg-[#159B9B]/15 blur-3xl" />

          <div className="relative z-10">
            <Link href="/" className="inline-flex items-center gap-3">
              <span className="flex size-12 items-center justify-center rounded-2xl bg-[#159B9B] text-white">
                <Store size={25} />
              </span>

              <span className="text-2xl font-extrabold tracking-tight">
                DOKKAN
              </span>
            </Link>

            <div className="mt-24">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-sm font-bold text-[#A8DDD5]">
                <LockKeyhole size={17} />
                أمان حسابك أولويتنا
              </span>

              <h1 className="mt-7 text-4xl font-extrabold leading-[1.5] lg:text-5xl">
                استعد الوصول
                <br />
                <span className="text-[#39C6B5]">
                  إلى حسابك.
                </span>
              </h1>

              <p className="mt-6 max-w-sm text-base leading-9 text-[#C3CFD9]">
                سنساعدك على استعادة حسابك من خلال رابط آمن
                يُرسل إلى بريدك الإلكتروني.
              </p>
            </div>
          </div>

          <div className="relative z-10 flex items-center justify-between border-t border-white/10 pt-6 text-xs text-[#A8B8C8]">
            <span>© ٢٠٢٦ DOKKAN</span>
            <span>إدارة متجرك بذكاء</span>
          </div>
        </div>

        {/* Recovery form */}
        <div className="flex flex-col justify-center p-7 sm:p-10 lg:p-14">
          <div className="mb-8 md:hidden">
            <Link href="/" className="inline-flex items-center gap-3">
              <span className="flex size-11 items-center justify-center rounded-xl bg-[#159B9B] text-white">
                <Store size={23} />
              </span>

              <span className="text-2xl font-extrabold text-[#142B45]">
                DOKKAN
              </span>
            </Link>
          </div>

          <Link
            href="/login"
            className="inline-flex w-fit items-center gap-2 text-sm font-bold text-[#159B9B] transition hover:text-[#117F80]"
          >
            <ArrowRight size={17} />
            العودة لتسجيل الدخول
          </Link>

          <div className="mt-9">
            <span className="text-sm font-bold text-[#159B9B]">
              استعادة الحساب
            </span>

            <h2 className="mt-2 text-2xl font-extrabold text-[#142B45] sm:text-3xl">
              نسيت كلمة المرور؟
            </h2>

            <p className="mt-3 text-sm leading-8 text-[#647789]">
              أدخل البريد الإلكتروني المرتبط بحسابك،
              وسنرسل لك رابطًا آمنًا لاختيار كلمة مرور جديدة.
            </p>
          </div>

          <form
            onSubmit={submit}
            className="mt-8 flex flex-col gap-5"
          >
            <label className="flex flex-col gap-2 text-sm font-bold text-[#26384A]">
              البريد الإلكتروني

              <div className="flex items-center gap-3 rounded-xl border border-[#DCE4EB] bg-white px-4 py-3.5 transition focus-within:border-[#159B9B] focus-within:ring-4 focus-within:ring-[#159B9B]/10">
                <Mail
                  size={19}
                  className="shrink-0 text-[#94A3B8]"
                />

                <input
                  required
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) =>
                    setEmail(event.target.value)
                  }
                  placeholder="name@company.com"
                  className="w-full bg-transparent text-sm text-[#142B45] outline-none placeholder:text-[#94A3B8]"
                />
              </div>
            </label>

            {error && (
              <p
                role="alert"
                className="rounded-xl border border-[#F5CACA] bg-[#FCEAEA] p-3 text-sm font-bold leading-7 text-[#C44545]"
              >
                {error}
              </p>
            )}

            {message && (
              <p
                role="status"
                className="rounded-xl border border-[#BDE5D9] bg-[#EAF7F2] p-3 text-sm font-bold leading-7 text-[#187A68]"
              >
                {message}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="mt-2 flex w-full items-center justify-center gap-3 rounded-xl bg-[#159B9B] py-4 font-extrabold text-white shadow-lg shadow-[#159B9B]/15 transition hover:bg-[#117F80] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy
                ? 'جارٍ إرسال الرابط...'
                : 'إرسال رابط الاستعادة'}
            </button>
          </form>

          <div className="mt-8 border-t border-[#E1E8EE] pt-6">
            <p className="text-center text-sm text-[#647789]">
              تذكرت كلمة المرور؟
              {' '}
              <Link
                href="/login"
                className="font-extrabold text-[#159B9B] transition hover:text-[#117F80] hover:underline"
              >
                تسجيل الدخول
              </Link>
            </p>
          </div>
        </div>
      </section>
    </main>
  )
}
