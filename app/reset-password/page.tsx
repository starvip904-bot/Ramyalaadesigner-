
'use client'

import { type FormEvent, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  LockKeyhole,
  Store,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

export default function ResetPasswordPage() {
  const router = useRouter()

  const [supabase, setSupabase] =
    useState<ReturnType<typeof createClient> | null>(null)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState(true)
  const [hasSession, setHasSession] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)

  useEffect(() => {
    let active = true
    let subscription: { unsubscribe: () => void } | undefined

    async function initialize() {
      try {
        const client = createClient()

        if (!active) return

        setSupabase(client)

        const {
          data: { subscription: authSubscription },
        } = client.auth.onAuthStateChange((_event, session) => {
          if (!active) return
          setHasSession(Boolean(session))
          setChecking(false)
        })

        subscription = authSubscription

        const {
          data: { session },
          error: sessionError,
        } = await client.auth.getSession()

        if (!active) return

        if (sessionError) {
          setError(sessionError.message)
        }

        setHasSession(Boolean(session))
        setChecking(false)
      } catch (err) {
        if (!active) return

        setError(
          err instanceof Error
            ? err.message
            : 'تعذر تهيئة الاتصال بخدمة الاستعادة.'
        )
        setChecking(false)
      }
    }

    initialize()

    return () => {
      active = false
      subscription?.unsubscribe()
    }
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')

    if (busy) return

    if (!supabase) {
      setError('الاتصال بالخدمة غير جاهز. أعد تحميل الصفحة.')
      return
    }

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
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession()

      if (sessionError) throw sessionError

      if (!session) {
        setHasSession(false)
        throw new Error(
          'جلسة الاستعادة غير موجودة أو انتهت صلاحيتها. اطلب رابط استعادة جديدًا.'
        )
      }

      const { error: updateError } =
        await supabase.auth.updateUser({ password })

      if (updateError) throw updateError

      router.replace('/auth/callback')
      router.refresh()
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'حدث خطأ غير معروف أثناء تحديث كلمة المرور.'

      setError(`تعذر تحديث كلمة المرور: ${message}`)
      setBusy(false)
    }
  }

  return (
    <main
      dir="rtl"
      className="flex min-h-screen items-center justify-center bg-[#F5F7FA] p-4 sm:p-6"
    >
      <section className="w-full max-w-5xl overflow-hidden rounded-[2rem] border border-[#E1E8EE] bg-white shadow-[0_20px_60px_rgba(20,43,69,0.10)] md:grid md:min-h-[600px] md:grid-cols-2">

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
                حماية حسابك
              </span>

              <h1 className="mt-7 text-4xl font-extrabold leading-[1.5] lg:text-5xl">
                كلمة مرور
                <br />
                <span className="text-[#39C6B5]">
                  جديدة وآمنة.
                </span>
              </h1>

              <p className="mt-6 max-w-sm text-base leading-9 text-[#C3CFD9]">
                اختر كلمة مرور جديدة لحسابك، ثم تابع استخدام
                دكان وإدارة تجارتك بأمان.
              </p>
            </div>
          </div>

          <div className="relative z-10 flex items-center justify-between border-t border-white/10 pt-6 text-xs text-[#A8B8C8]">
            <span>© ٢٠٢٦ DOKKAN</span>
            <span>إدارة متجرك بذكاء</span>
          </div>
        </div>

        {/* Reset form */}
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

          <span className="text-sm font-bold text-[#159B9B]">
            تأمين الحساب
          </span>

          <h1 className="mt-2 text-2xl font-extrabold text-[#142B45] sm:text-3xl">
            تعيين كلمة مرور جديدة
          </h1>

          <p className="mt-3 text-sm leading-8 text-[#647789]">
            أدخل كلمة المرور الجديدة وأعد كتابتها للتأكيد.
          </p>

          {checking ? (
            <div
              role="status"
              className="mt-8 rounded-xl border border-[#DCE4EB] bg-[#F8FAFC] p-5 text-sm font-bold leading-7 text-[#647789]"
            >
              جارٍ التحقق من رابط الاستعادة...
            </div>
          ) : !hasSession ? (
            <div className="mt-8 space-y-5">
              <div
                role="alert"
                className="rounded-xl border border-[#F5CACA] bg-[#FCEAEA] p-4 text-sm font-bold leading-7 text-[#C44545]"
              >
                {error ||
                  'لا توجد جلسة استعادة صالحة. اطلب رابط استعادة جديدًا.'}
              </div>

              <button
                type="button"
                onClick={() => router.replace('/forgot-password')}
                className="flex w-full items-center justify-center gap-3 rounded-xl bg-[#159B9B] py-4 font-extrabold text-white transition hover:bg-[#117F80]"
              >
                طلب رابط استعادة جديد
                <ArrowRight size={18} />
              </button>

              <Link
                href="/login"
                className="block text-center text-sm font-bold text-[#159B9B] hover:underline"
              >
                العودة لتسجيل الدخول
              </Link>
            </div>
          ) : (
            <form
              onSubmit={submit}
              className="mt-8 flex flex-col gap-5"
            >
              <label className="flex flex-col gap-2 text-sm font-bold text-[#26384A]">
                كلمة المرور الجديدة

                <div className="flex items-center gap-3 rounded-xl border border-[#DCE4EB] bg-white px-4 py-3.5 transition focus-within:border-[#159B9B] focus-within:ring-4 focus-within:ring-[#159B9B]/10">
                  <LockKeyhole
                    size={19}
                    className="shrink-0 text-[#94A3B8]"
                  />

                  <input
                    required
                    minLength={6}
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(event) =>
                      setPassword(event.target.value)
                    }
                    placeholder="٦ أحرف على الأقل"
                    className="w-full bg-transparent text-sm text-[#142B45] outline-none placeholder:text-[#94A3B8]"
                  />

                  <button
                    type="button"
                    onClick={() =>
                      setShowPassword((value) => !value)
                    }
                    className="shrink-0 text-xs font-bold text-[#159B9B]"
                    aria-label={
                      showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'
                    }
                  >
                    {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
                  </button>
                </div>
              </label>

              <label className="flex flex-col gap-2 text-sm font-bold text-[#26384A]">
                تأكيد كلمة المرور

                <div className="flex items-center gap-3 rounded-xl border border-[#DCE4EB] bg-white px-4 py-3.5 transition focus-within:border-[#159B9B] focus-within:ring-4 focus-within:ring-[#159B9B]/10">
                  <Check
                    size={19}
                    className="shrink-0 text-[#94A3B8]"
                  />

                  <input
                    required
                    minLength={6}
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(event) =>
                      setConfirmPassword(event.target.value)
                    }
                    placeholder="أعد كتابة كلمة المرور"
                    className="w-full bg-transparent text-sm text-[#142B45] outline-none placeholder:text-[#94A3B8]"
                  />

                  <button
                    type="button"
                    onClick={() =>
                      setShowConfirmPassword((value) => !value)
                    }
                    className="shrink-0 text-xs font-bold text-[#159B9B]"
                    aria-label={
                      showConfirmPassword
                        ? 'إخفاء تأكيد كلمة المرور'
                        : 'إظهار تأكيد كلمة المرور'
                    }
                  >
                    {showConfirmPassword ? (
                      <EyeOff size={19} />
                    ) : (
                      <Eye size={19} />
                    )}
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

              <button
                type="submit"
                disabled={busy || !hasSession || !supabase}
                className="mt-2 flex w-full items-center justify-center gap-3 rounded-xl bg-[#159B9B] py-4 font-extrabold text-white shadow-lg shadow-[#159B9B]/15 transition hover:bg-[#117F80] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy ? 'جارٍ حفظ كلمة المرور...' : 'حفظ كلمة المرور'}
              </button>
            </form>
          )}
        </div>
      </section>
    </main>
  )
}
