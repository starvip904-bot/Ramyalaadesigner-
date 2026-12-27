import { redirect } from 'next/navigation'

import DokkanApp from '@/components/dokkan-app'
import PosPage from '@/components/pos-page'

import { getIndependentPosContext } from '@/lib/independent-pos-context'
import { getIndependentPosData } from '@/lib/independent-pos-repository'

import { requireRedaContext } from '@/lib/reda-scope'
import {
  listDokkanPosCatalog,
  listDokkanCustomers,
  getDokkanStoreSettings,
} from '@/lib/dokkan-repository'

export const dynamic = 'force-dynamic'

export default async function PosRoute() {
  const independent = await getIndependentPosContext()

  if (independent) {
    const data = await getIndependentPosData(
      independent.storeId,
      independent.branches
    )

    return (
      <DokkanApp
        type="pos"
        user={{
          displayName: independent.employeeName,
          role: independent.actorKind,
          storeName: independent.storeName,
        }}
        content={
          <PosPage
            initialData={{
              ...data,
              customers: data.customers,
            }}
            taxEnabled={Boolean(data.settings?.tax_enabled)}
            taxRate={Number(data.settings?.tax_rate ?? 0)}
          />
        }
      />
    )
  }

  try {
    const reda = await requireRedaContext([
      'owner',
      'admin',
      'manager',
      'cashier',
    ])

    const storeId = reda.storeId

    const [data, customers, settings] = await Promise.all([
      listDokkanPosCatalog(storeId),
      listDokkanCustomers(storeId),
      getDokkanStoreSettings(storeId),
    ])

    return (
      <DokkanApp
        type="pos"
        user={{
          displayName:
            reda.membership.display_name ||
            reda.user.user_metadata?.display_name ||
            reda.user.email ||
            'مستخدم',
          role: reda.membership.role || null,
          storeName: reda.storeName,
        }}
        content={
          <PosPage
            initialData={{
              ...data,
              customers,
            }}
            taxEnabled={Boolean(settings?.tax_enabled)}
            taxRate={Number(settings?.tax_rate ?? 0)}
          />
        }
      />
    )
  } catch {
    redirect('/login')
  }
}