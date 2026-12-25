
import { notFound } from 'next/navigation'

import DokkanApp from '@/components/dokkan-app'
import ReturnsManagementPage from '@/components/returns-management-page'
import StoreSectionPinPrompt from '@/components/store-section-pin-prompt'

import { requireRedaContext } from '@/lib/reda-scope'
import {
  requireStorePinSession,
} from '@/lib/store-section-pin'

import {
  getReturnsPageData,
  RETURNS_PAGE_ROLES,
} from '@/lib/returns-repository'

export default async function ReturnsPage() {
  const reda = await requireRedaContext()

  if (!RETURNS_PAGE_ROLES.includes(reda.membership.role)) {
    notFound()
  }

  try {
    await requireStorePinSession(reda, 'owner')
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'STORE_PIN_REQUIRED'
    ) {
      const user = {
        displayName:
          reda.membership.display_name ||
          reda.user.user_metadata?.display_name ||
          reda.user.email ||
          'مستخدم',
        role: reda.membership.role || null,
        storeName: reda.storeName,
      }

      return (
        <DokkanApp
          type="returns"
          user={user}
          content={
            <StoreSectionPinPrompt pinType="owner" />
          }
        />
      )
    }

    throw error
  }

  const data = await getReturnsPageData()

  const user = {
    displayName:
      reda.membership.display_name ||
      reda.user.user_metadata?.display_name ||
      reda.user.email ||
      'مستخدم',
    role: reda.membership.role || null,
    storeName: reda.storeName,
  }

  return (
    <DokkanApp
      type="returns"
      user={user}
      content={
        <ReturnsManagementPage
          sales={data.sales}
          returns={data.returns}
          userRole={user.role}
          exchangeProducts={data.exchangeProducts}
          exchangeSettlements={data.exchangeSettlements}
        />
      }
    />
  )
}
