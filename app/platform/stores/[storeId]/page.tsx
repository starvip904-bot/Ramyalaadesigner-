import { redirect } from 'next/navigation'
import { getPlatformStoreDetailsAction } from '@/app/actions/platform-stores'
import { requirePlatformOwner } from '@/lib/tenant-context'
import PlatformStoreDetailsView from './platform-store-details-view'

export const metadata = {
  title: 'تفاصيل المتجر | DOKKAN Platform',
  description: 'إدارة بيانات المتجر وحالته وفروعه وأعضائه.',
}

export default async function PlatformStoreDetailsPage({
  params,
}: {
  params: Promise<{ storeId: string }>
}) {
  await requirePlatformOwner().catch(() => {
    redirect('/dashboard')
  })

  const { storeId } = await params
  const data = await getPlatformStoreDetailsAction(storeId)

  return (
    <main
      className="min-h-screen bg-[#F3F7F8] p-4 text-[#142B45] md:p-7"
      dir="rtl"
    >
      <div className="mx-auto max-w-[1500px]">
        <PlatformStoreDetailsView initialData={data} />
      </div>
    </main>
  )
}