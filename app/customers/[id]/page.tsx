
import { notFound } from 'next/navigation'

import DokkanApp from '@/components/dokkan-app'
import CustomerProfilePage from '@/components/customer-profile-page'
import { requireRedaContext } from '@/lib/reda-scope'
import { getCustomerProfileData } from '@/lib/customer-profile-repository'

export default async function CustomerDetailsRoute({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params

  if (!id) {
    notFound()
  }

  const context = await requireRedaContext()

  let data

  try {
    data = await getCustomerProfileData(id)
  } catch (error) {
    if (
      error instanceof Error &&
      (
        error.message === 'CUSTOMER_NOT_FOUND_OR_ACCESS_DENIED' ||
        error.message === 'CUSTOMER_ID_REQUIRED'
      )
    ) {
      notFound()
    }

    throw error
  }

  const user = {
    displayName:
      context.membership.display_name ||
      context.user.user_metadata?.display_name ||
      context.user.email ||
      'مستخدم',
    role: context.membership.role || null,
    storeName: context.storeName,
  }

  return (
    <DokkanApp
      type="customers"
      user={user}
      content={<CustomerProfilePage data={data} />}
    />
  )
}
