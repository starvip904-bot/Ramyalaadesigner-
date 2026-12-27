
'use client'

import { useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowRight,
  LockKeyhole,
  Store,
} from 'lucide-react'

import { startCashierSession } from '@/app/actions/cashier-sessions'

export default function CashierLoginPage() {
  const router = useRouter()

  const [storeCode, setStoreCode] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault()

    if (busy) return

    setError('')

    const normalizedCode = storeCode
      .trim()
      .toUpperCase()

    if (!/^[A-F0-9]{10}$/.test(normalizedCode)) {
      setError('كود المتجر يجب أن يتكون من 10 أحرف وأرقام.')
      return
    }

    if (!/^\d{6,12}$/.test(pin)) {
      setError('رمز PIN يجب أن يتكون من 6 إلى 12 رقمًا.')
      return
    }

    setBusy(true)

    try {
      await startCashierSession({
        storeCode: normalizedCode,
        pin,
      })

      router.replace('/pos')
      router.refresh()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر تسجيل الدخول. حاول مرة أخرى.'
      )

      setBusy(false)
    }
  }

  return (
    <main
      dir="rtl"
      className="flex min-h-screen items-center justify-center bg-[#F5F7FA] p-4"
    >
      <div className="w-full max-w-md overflow-hidden rounded-[2rem] border border-[#E1E8EE] bg-white shadow-[0_20px_60px_rgba(20,43,69,0.10)]">
        <div className="bg-[#142B45] px-6 py-9 text-center text-white sm:px-9">
          <div className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-[#159B9B] shadow-lg shadow-[#159B9B]/20">
            <Store size={30} />
          </div>

          <h1 className="mt-5 text-2xl font-extrabold">
            DOKKAN
          </h1>

          <p className="mt-2 text-sm text-white/75">
            إدارة متجرك بذكاء
          </p>

          <div className="mx-auto mt-6 h-1 w-16 rounded-full bg-[#159B9B]" />
        </div>

        <div className="p-6 sm:p-9">
          <div className="text-center">
            <h2 className="text-xl font-extrabold text-[#142B45]">
              دخول الكاشير
            </h2>

            <p className="mt-2 text-sm leading-7 text-[#647789]">
              أدخل كود المتجر ورمز PIN الخاص بك لفتح نقطة البيع.
            </p>
          </div>

          <form
            onSubmit={handleSubmit}
            className="mt-8 space-y-5"
          >
            <div>
              <label
                htmlFor="store-code"
                className="mb-2 block text-sm font-bold text-[#142B45]"
              >
                كود المتجر
              </label>

              <div className="relative">
                <Store
                  size={19}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-[#647789]"
                />

                <input
                  id="store-code"
                  type="text"
                  value={storeCode}
                  onChange={(event) =>
                    setStoreCode(
                      event.target.value
                        .toUpperCase()
                        .replace(/[^A-F0-9]/g, '')
                        .slice(0, 10)
                    )
                  }
                  placeholder="أدخل كود المتجر"
                  autoComplete="off"
                  maxLength={10}
                  required
                  className="w-full rounded-xl border border-[#DCE4EB] bg-white py-3.5 pr-12 pl-4 text-left font-bold tracking-widest text-[#142B45] outline-none transition focus:border-[#159B9B] focus:ring-4 focus:ring-[#159B9B]/10"
                  dir="ltr"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="cashier-pin"
                className="mb-2 block text-sm font-bold text-[#142B45]"
              >
                رمز PIN الكاشير
              </label>

              <div className="relative">
                <LockKeyhole
                  size={19}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-[#647789]"
                />

                <input
                  id="cashier-pin"
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={pin}
                  onChange={(event) =>
                    setPin(
                      event.target.value
                        .replace(/\D/g, '')
                        .slice(0, 12)
                    )
                  }
                  placeholder="أدخل رمز PIN"
                  autoComplete="current-password"
                  maxLength={12}
                  required
                  className="w-full rounded-xl border border-[#DCE4EB] bg-white py-3.5 pr-12 pl-4 text-left font-bold tracking-[0.35em] text-[#142B45] outline-none transition focus:border-[#159B9B] focus:ring-4 focus:ring-[#159B9B]/10"
                  dir="ltr"
                />
              </div>

              <p className="mt-2 text-xs text-[#647789]">
                من 6 إلى 12 رقمًا.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-6 text-red-700"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#159B9B] px-5 py-4 font-extrabold text-white transition hover:bg-[#117F80] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? (
                'جارٍ تسجيل الدخول...'
              ) : (
                <>
                  <span>دخول نقطة البيع</span>
                  <ArrowRight size={19} />
                </>
              )}
            </button>
          </form>

          <div className="mt-7 space-y-3 border-t border-[#E1E8EE] pt-5 text-center">
            <Link
              href="/manager/login"
              className="block text-sm font-bold text-[#647789] transition hover:text-[#159B9B]"
            >
              دخول مدير المتجر
            </Link>

            <Link
              href="/login"
              className="block text-sm font-bold text-[#647789] transition hover:text-[#159B9B]"
            >
              دخول مالك المتجر
            </Link>
          </div>
        </div>
      </div>
    </main>
  )
}
