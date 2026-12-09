
import { redirect } from 'next/navigation'
import { requirePlatformOwner } from '@/lib/tenant-context'
import SubscriptionsManager, {
  type PlatformSubscription,
} from './subscriptions-manager'

export const metadata = {
  title: 'إدارة الاشتراكات | DOKKAN Platform',
  description: 'متابعة اشتراكات المتاجر وخططها ومددها.',
}

export default async function PlatformSubscriptionsPage() {
  const { supabase } = await requirePlatformOwner().catch(() =>
    redirect('/dashboard'),
  )

  const { data, error } = await supabase.rpc(
    'dokkan_platform_stores_admin',
  )

  if (error) {
    console.error('[platform-subscriptions]', {
      code: error.code,
    })

    throw new Error('تعذر تحميل اشتراكات المتاجر.')
  }

  return (
    <main
      dir="rtl"
      className="min-h-screen bg-[#F3F7F8] p-4 text-[#142B45] md:p-7"
    >
      <div className="mx-auto max-w-[1500px]">
        <header className="overflow-hidden rounded-[28px] bg-gradient-to-l from-[#102A43] via-[#173D59] to-[#159B9B] p-6 text-white shadow-lg md:p-8">
          <p className="text-sm font-extrabold text-[#B8F0E8]">
            DOKKAN PLATFORM CONTROL
          </p>

          <h1 className="mt-4 text-3xl font-black">
            إدارة الاشتراكات
          </h1>

          <p className="mt-3 max-w-2xl text-sm leading-7 text-white/80">
            متابعة الخطط وحالة الاشتراكات وتواريخ بدايتها
            وانتهائها لكل المتاجر المسجلة على المنصة.
          </p>
        </header>

        <section className="mt-6">
          <SubscriptionsManager
            stores={(data ?? []) as PlatformSubscription[]}
          />
        </section>
      </div>
    </main>
  )
}
