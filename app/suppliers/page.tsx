
import DokkanApp from '@/components/dokkan-app'
import SuppliersManagementPage from '@/components/suppliers-management-page'
import { requireRedaContext } from '@/lib/reda-scope'
import { listDokkanSuppliers } from '@/lib/dokkan-repository'

export default async function SuppliersPage() {
  const context = await requireRedaContext()
  const storeId = context.storeId

  const suppliers = await listDokkanSuppliers(storeId)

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
      type="suppliers"
      user={user}
      content={
        <SuppliersManagementPage
          storeId={storeId}
          initialSuppliers={suppliers}
        />
      }
    />
  )
}
