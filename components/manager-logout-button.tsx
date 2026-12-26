'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { LogOut } from 'lucide-react'

import { endManagerSession } from '@/app/actions/manager-sessions'

export default function ManagerLogoutButton() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function handleLogout() {
    if (busy) return

    setBusy(true)
    setError('')

    try {
      await endManagerSession()
      router.replace('/manager/login')
      router.refresh()
    } catch {
      setError('تعذر إنهاء الجلسة. حاول مرة أخرى.')
      setBusy(false)
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={handleLogout}
        disabled={busy}
        className="flex items-center justify-center gap-2 rounded-xl border border-white/20 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-white/10 disabled:opacity-60"
      >
        <LogOut size={17} />
        {busy ? 'جارٍ الخروج...' : 'تسجيل الخروج'}
      </button>

      {error && (
        <p className="mt-2 text-xs text-red-200">
          {error}
        </p>
      )}
    </div>
  )
}