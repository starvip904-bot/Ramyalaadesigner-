
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requirePlatformOwner } from '@/lib/tenant-context'
import { getPlatformSubscriptionRequestsAction } from '@/app/actions/subscription-requests'
import SubscriptionRequestsManager from './subscription-requests-manager'

export const metadata = {
  title: 'طلبات الاشتراك | DOKKAN Platform',
  description: 'مراجعة طلبات الاشتراك وإثباتات الدفع.',
}

export default async function PlatformSubscriptionRequestsPage() {
  await requirePlatformOwner().catch(() => redirect('/dashboard'))

  const requests = await getPlatformSubscriptionRequestsAction('all')

  return (
    <main
      className="min-h-screen bg-[#f7f9fc] p-4 text-slate-950 md:p-8"
      dir="rtl"
    >
      <div className="mx-auto flex max-w-[1500px] flex-col gap-6">
        <nav className="flex flex-wrap items-center gap-3 text-sm">
          <Link
            href="/platform"
            className="font-bold text-blue-700 hover:text-blue-900"
          >
            لوحة المنصة
          </Link>

          <span className="text-slate-400">/</span>

          <span className="font-semibold text-slate-500">
            طلبات الاشتراك
          </span>
        </nav>

        <SubscriptionRequestsManager
          initialRequests={requests}
          initialStatus="pending"
        />
      </div>
    </main>
  )
}
