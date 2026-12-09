
'use client'

import Link from 'next/link'
import { useState } from 'react'
import type { FormEvent } from 'react'
import {
  ArrowLeft,
  LockKeyhole,
  Mail,
  ShieldCheck,
  Store,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

function AuthBrand() {
  return (
    <Link href="/" className="inline-flex items-center gap-3">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-[#159B9B] text-white shadow-lg shadow-[#159B9B]/20">
        <Store size={25} />
      </span>
      <span className="text-2xl font-extrabold tracking-tight text-white">
        DOKKAN
      </span>
    </Link>
  )
}

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (busy) return

    setBusy(true)
    setError('')

    try {
      const { error: signInError } =
        await createClient().auth.signInWithPassword({
          email: email.trim(),
          password,
        })

      if (signInError) {
        setError(
          signInError.message.toLowerCase().includes('confirm')
            ? 'يجب تأكيد بريدك الإلكتروني أولًا. تحقق من صندوق الوارد.'
            : 'البريد الإلكتروني أو كلمة المرور غير صحيحة.'
        )
        setBusy(false)
        return
      }

      window.location.assign('/auth/callback')
    } catch {
      setError('تعذر تسجيل الدخول حاليًا. حاول مرة أخرى.')
      setBusy(false)
    }
  }

  return (
    <main
      dir="rtl"
      className="flex min-h-screen items-center justify-center bg-[#F5F7FA] p-4 sm:p-6"
    >
      <div className="grid w-full max-w-5xl overflow-hidden rounded-[2rem] border border-[#E1E8EE] bg-white shadow-[0_20px_60px_rgba(20,43,69,0.10)] md:min-h-[620px] md:grid-cols-2">

        {/* Brand panel */}
        <section className="relative hidden overflow-hidden bg-[#142B45] p-10 text-white md:flex md:flex-col md:justify-between lg:p-14">
          <div className="pointer-events-none absolute -left-24 -top-24 size-80 rounded-full bg-[#159B9B]/20 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-28 -right-20 size-80 rounded-full bg-[#159B9B]/15 blur-3xl" />

          <div className="relative z-10">
            <AuthBrand />

            <div className="mt-28">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-sm font-bold text-[#A8DDD5]">
                <ShieldCheck size={17} />
                إدارة تجارتك بثقة
              </span>

              <h1 className="mt-7 text-4xl font-extrabold leading-[1.5] lg:text-5xl">
                كل تجارتك،
                <br />
                <span className="text-[#39C6B5]">
                  في مكان واحد.
                </span>
              </h1>

              <p className="mt-6 max-w-sm text-base leading-9 text-[#C3CFD9]">
                نظّم منتجاتك ومخزونك ومبيعاتك وفروعك من منصة واحدة،
                وتابع أعمالك بسهولة من أي مكان.
              </p>
            </div>
          </div>

          <div className="relative z-10 flex items-center justify-between border-t border-white/10 pt-6 text-xs text-[#A8B8C8]">
            <span>© ٢٠٢٦ DOKKAN</span>
            <span>إدارة متجرك بذكاء</span>
          </div>
        </section>

        {/* Login form */}
        <section className="flex flex-col justify-center p-7 sm:p-12 lg:p-14">
          <div className="mb-10 md:hidden">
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
              مرحبًا بعودتك
            </span>

            <h1 className="mt-2 text-2xl font-extrabold text-[#142B45] sm:text-3xl">
              تسجيل الدخول
            </h1>

            <p className="mt-3 text-sm leading-7 text-[#647789]">
              أدخل بيانات حسابك للوصول إلى لوحة إدارة متجرك.
            </p>
          </div>

          <form
            onSubmit={submit}
            className="mt-9 flex flex-col gap-5"
          >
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
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="أدخل كلمة المرور"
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

            <div className="flex justify-start">
              <Link
                href="/forgot-password"
                className="text-sm font-bold text-[#159B9B] transition hover:text-[#117F80] hover:underline"
              >
                نسيت كلمة المرور؟
              </Link>
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-xl border border-[#F5CACA] bg-[#FCEAEA] p-3 text-sm font-bold leading-7 text-[#C44545]"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="flex items-center justify-center gap-3 rounded-xl bg-[#159B9B] py-4 font-extrabold text-white shadow-lg shadow-[#159B9B]/15 transition hover:bg-[#117F80] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? 'جارٍ تسجيل الدخول...' : 'تسجيل الدخول'}
              {!busy && <ArrowLeft size={19} />}
            </button>
          </form>

          <div className="mt-9 border-t border-[#E1E8EE] pt-7">
            <p className="text-center text-sm text-[#647789]">
              ليس لديك حساب؟
              {' '}
              <Link
                href="/sign-up"
                className="font-extrabold text-[#159B9B] transition hover:text-[#117F80] hover:underline"
              >
                إنشاء حساب جديد
              </Link>
            </p>
          </div>
        </section>
      </div>
    </main>
  )
}
