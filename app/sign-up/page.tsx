'use client'

import Link from 'next/link'
import { useState } from 'react'
import type { FormEvent } from 'react'
import {
  ArrowLeft,
  Check,
  LockKeyhole,
  Mail,
  ShieldCheck,
  Store,
  UserRound,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

const ALLOWED_PLANS = ['basic', 'professional', 'enterprise'] as const

type PaidPlan = (typeof ALLOWED_PLANS)[number]

export default function SignUpPage() {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)

  function getOnboardingPath() {
    const params = new URLSearchParams(window.location.search)
    const requestedPlan = params.get('plan')

    const selectedPlan: PaidPlan | null =
      requestedPlan &&
      ALLOWED_PLANS.includes(requestedPlan as PaidPlan)
        ? (requestedPlan as PaidPlan)
        : null

    return selectedPlan
      ? `/onboarding/store?plan=${encodeURIComponent(selectedPlan)}`
      : '/onboarding/store'
  }

  function getEmailRedirectUrl(onboardingPath: string) {
    const configuredRedirect =
      process.env.NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL

    const redirectUrl = new URL(
      configuredRedirect || '/auth/callback',
      window.location.origin
    )

    redirectUrl.searchParams.set('next', onboardingPath)

    return redirectUrl.toString()
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (busy) return

    setError('')
    setMessage('')

    if (password.length < 6) {
      setError('كلمة المرور يجب ألا تقل عن 6 أحرف.')
      return
    }

    if (password !== confirmPassword) {
      setError('كلمتا المرور غير متطابقتين.')
      return
    }

    setBusy(true)

    try {
      const onboardingPath = getOnboardingPath()

      const { data, error: signUpError } =
        await createClient().auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              display_name: name.trim(),
            },
            emailRedirectTo: getEmailRedirectUrl(onboardingPath),
          },
        })

      if (signUpError) {
        const errorMessage = signUpError.message.toLowerCase()

        if (errorMessage.includes('rate')) {
          setError('تم تجاوز عدد المحاولات. حاول لاحقًا.')
        } else if (errorMessage.includes('password')) {
          setError('كلمة المرور ضعيفة. استخدم ٦ أحرف على الأقل.')
        } else if (
          errorMessage.includes('already registered') ||
          errorMessage.includes('already exists')
        ) {
          setError('هذا البريد الإلكتروني مسجل بالفعل. جرّب تسجيل الدخول.')
        } else {
          setError('تعذر إنشاء الحساب. تحقق من البيانات وحاول مرة أخرى.')
        }

        return
      }

      if (data.session) {
        window.location.assign(onboardingPath)
        return
      }

      setMessage(
        'تم إنشاء الحساب بنجاح. افتح رسالة التأكيد في بريدك الإلكتروني، وبعد تأكيد البريد ستنتقل لإنشاء متجرك واختيار باقة مدفوعة.'
      )
    } catch {
      setError('حدث خطأ أثناء إنشاء الحساب. حاول مرة أخرى بعد قليل.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main
      dir="rtl"
      className="flex min-h-screen items-center justify-center bg-[#F5F7FA] p-4 sm:p-6"
    >
      <div className="grid w-full max-w-5xl overflow-hidden rounded-[2rem] border border-[#E1E8EE] bg-white shadow-[0_20px_60px_rgba(20,43,69,0.10)] md:min-h-[700px] md:grid-cols-2">
        {/* Brand panel */}
        <section className="relative hidden overflow-hidden bg-[#142B45] p-10 text-white md:flex md:flex-col md:justify-between lg:p-14">
          <div className="pointer-events-none absolute -left-24 -top-24 size-80 rounded-full bg-[#159B9B]/20 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-28 -right-20 size-80 rounded-full bg-[#159B9B]/15 blur-3xl" />

          <div className="relative z-10">
            <Link href="/" className="inline-flex items-center gap-3">
              <span className="flex size-12 items-center justify-center rounded-2xl bg-[#159B9B] text-white shadow-lg shadow-[#159B9B]/20">
                <Store size={25} />
              </span>
              <span className="text-2xl font-extrabold tracking-tight text-white">
                DOKKAN
              </span>
            </Link>

            <div className="mt-28">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-sm font-bold text-[#A8DDD5]">
                <ShieldCheck size={17} />
                ابدأ رحلتك التجارية
              </span>

              <h1 className="mt-7 text-4xl font-extrabold leading-[1.5] lg:text-5xl">
                حسابك الجديد،
                <br />
                <span className="text-[#39C6B5]">
                  بداية نجاحك.
                </span>
              </h1>

              <p className="mt-6 max-w-sm text-base leading-9 text-[#C3CFD9]">
                أنشئ حسابك وابدأ تنظيم تجارتك وإدارة منتجاتك ومخزونك
                ومبيعاتك وفروعك من مكان واحد.
              </p>
            </div>
          </div>

          <div className="relative z-10 flex items-center justify-between border-t border-white/10 pt-6 text-xs text-[#A8B8C8]">
            <span>© ٢٠٢٦ DOKKAN</span>
            <span>إدارة متجرك بذكاء</span>
          </div>
        </section>

        {/* Sign up form */}
        <section className="flex flex-col justify-center p-7 sm:p-10 lg:p-12">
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

          <div>
            <span className="text-sm font-bold text-[#159B9B]">
              أهلًا بك في دكان
            </span>

            <h1 className="mt-2 text-2xl font-extrabold text-[#142B45] sm:text-3xl">
              إنشاء حساب جديد
            </h1>

            <p className="mt-3 text-sm leading-7 text-[#647789]">
              أدخل بياناتك لإنشاء حسابك، ثم أنشئ متجرك واختر الباقة
              المدفوعة المناسبة لك. يتم تفعيل المتجر بعد إرسال إثبات
              الدفع وموافقة إدارة دكان.
            </p>
          </div>

          <form
            onSubmit={submit}
            className="mt-7 flex flex-col gap-4"
          >
            <label className="flex flex-col gap-2 text-sm font-bold text-[#26384A]">
              الاسم

              <div className="flex items-center gap-3 rounded-xl border border-[#DCE4EB] bg-white px-4 py-3.5 transition focus-within:border-[#159B9B] focus-within:ring-4 focus-within:ring-[#159B9B]/10">
                <UserRound size={19} className="shrink-0 text-[#94A3B8]" />

                <input
                  required
                  maxLength={120}
                  autoComplete="name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="الاسم بالكامل"
                  className="w-full bg-transparent text-sm text-[#142B45] outline-none placeholder:text-[#94A3B8]"
                />
              </div>
            </label>

            <label className="flex flex-col gap-2 text-sm font-bold text-[#26384A]">
              البريد الإلكتروني

              <div className="flex items-center gap-3 rounded-xl border border-[#DCE4EB] bg-white px-4 py-3.5 transition focus-within:border-[#159B9B] focus-within:ring-4 focus-within:ring-[#159B9B]/10">
                <Mail size={19} className="shrink-0 text-[#94A3B8]" />

                <input
                  required
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="name@company.com"
                  className="w-full bg-transparent text-sm text-[#142B45] outline-none placeholder:text-[#94A3B8]"
                />
              </div>
            </label>

            <label className="flex flex-col gap-2 text-sm font-bold text-[#26384A]">
              كلمة المرور

              <div className="flex items-center gap-3 rounded-xl border border-[#DCE4EB] bg-white px-4 py-3.5 transition focus-within:border-[#159B9B] focus-within:ring-4 focus-within:ring-[#159B9B]/10">
                <LockKeyhole size={19} className="shrink-0 text-[#94A3B8]" />

                <input
                  required
                  minLength={6}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="٦ أحرف على الأقل"
                  className="w-full bg-transparent text-sm text-[#142B45] outline-none placeholder:text-[#94A3B8]"
                />

                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="shrink-0 text-xs font-bold text-[#159B9B] hover:text-[#117F80]"
                >
                  {showPassword ? 'إخفاء' : 'إظهار'}
                </button>
              </div>
            </label>

            <label className="flex flex-col gap-2 text-sm font-bold text-[#26384A]">
              تأكيد كلمة المرور

              <div className="flex items-center gap-3 rounded-xl border border-[#DCE4EB] bg-white px-4 py-3.5 transition focus-within:border-[#159B9B] focus-within:ring-4 focus-within:ring-[#159B9B]/10">
                <Check size={19} className="shrink-0 text-[#94A3B8]" />

                <input
                  required
                  minLength={6}
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  placeholder="أعد كتابة كلمة المرور"
                  className="w-full bg-transparent text-sm text-[#142B45] outline-none placeholder:text-[#94A3B8]"
                />

                <button
                  type="button"
                  onClick={() =>
                    setShowConfirmPassword((value) => !value)
                  }
                  className="shrink-0 text-xs font-bold text-[#159B9B] hover:text-[#117F80]"
                >
                  {showConfirmPassword ? 'إخفاء' : 'إظهار'}
                </button>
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
              className="mt-2 flex items-center justify-center gap-3 rounded-xl bg-[#159B9B] py-4 font-extrabold text-white shadow-lg shadow-[#159B9B]/15 transition hover:bg-[#117F80] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? 'جارٍ إنشاء الحساب...' : 'إنشاء الحساب'}
              {!busy && <ArrowLeft size={19} />}
            </button>
          </form>

          <div className="mt-7 border-t border-[#E1E8EE] pt-6">
            <p className="text-center text-sm text-[#647789]">
              لديك حساب بالفعل؟
              {' '}
              <Link
                href="/login"
                className="font-extrabold text-[#159B9B] transition hover:text-[#117F80] hover:underline"
              >
                تسجيل الدخول
              </Link>
            </p>
          </div>
        </section>
      </div>
    </main>
  )
}