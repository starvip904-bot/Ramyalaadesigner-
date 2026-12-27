
import DokkanApp from '@/components/dokkan-app'
import SupplierPurchasesHub from '@/components/supplier-purchases-hub'
import PurchasesPage from '@/components/purchases-page'
import SuppliersManagementPage from '@/components/suppliers-management-page'
import StoreSectionPinPrompt from '@/components/store-section-pin-prompt'
import { requireRedaContext } from '@/lib/reda-scope'
import { requireStorePinSession } from '@/lib/store-section-pin'
import {
  listDokkanSuppliers,
  listDokkanPurchases,
  listDokkanPurchaseCatalog,
} from '@/lib/dokkan-repository'

export default async function PurchasesRoutePage() {
  const context = await requireRedaContext()
  const storeId = context.storeId

  const user = {
    displayName:
      context.membership.display_name ||
      context.user.user_metadata?.display_name ||
      context.user.email ||
      'مستخدم',
    role: context.membership.role || null,
    storeName: context.storeName,
  }

  let suppliers: Awaited<ReturnType<typeof listDokkanSuppliers>> = []
  let purchases: Awaited<ReturnType<typeof listDokkanPurchases>> = []
  let catalog: Awaited<ReturnType<typeof listDokkanPurchaseCatalog>> | null = null
  let catalogNeedsPin = false

  try {
    await requireStorePinSession(context, 'owner')

    ;[suppliers, purchases] = await Promise.all([
      listDokkanSuppliers(storeId),
      listDokkanPurchases(storeId),
    ])
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'STORE_PIN_REQUIRED'
    ) {
      return (
        <DokkanApp
          type="purchases"
          user={user}
          content={<StoreSectionPinPrompt pinType="owner" />}
        />
      )
    }

    throw error
  }

  try {
    catalog = await listDokkanPurchaseCatalog(storeId)
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'STORE_PIN_REQUIRED'
    ) {
      catalogNeedsPin = true
    } else {
      throw error
    }
  }

  return (
    <DokkanApp
      type="purchases"
      user={user}
      content={
        <SupplierPurchasesHub
          initialTab="suppliers"
          suppliers={(suppliers ?? []).map(
            (supplier: (typeof suppliers)[number]) => ({
              id: supplier.id,
              name: supplier.name,
            })
          )}
          suppliersContent={
            <SuppliersManagementPage
              storeId={storeId}
              initialSuppliers={suppliers}
            />
          }
          purchasesContent={
            catalogNeedsPin || !catalog ? (
              <StoreSectionPinPrompt pinType="inventory" />
            ) : (
              <PurchasesPage
                storeId={storeId}
                initialPurchases={purchases}
                catalog={catalog}
              />
            )
          }
        />
      }
    />
  )
}
