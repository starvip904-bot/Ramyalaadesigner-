
import SalesPage from '@/components/sales-page'
import ReturnsManagementPage from '@/components/returns-management-page'
import InventoryCountsPage from '@/components/inventory-counts-page'
import SupplierStatementPage from '@/components/supplier-statement-page'
import StoreSectionPinPrompt from '@/components/store-section-pin-prompt'
import { notFound } from 'next/navigation'
import DokkanApp from '@/components/dokkan-app'
import DashboardPage from '@/components/dashboard-page'
import StoresPage from '@/components/stores-page'
import ProductInventoryPage from '@/components/product-inventory-page'
import InventoryTransfersPage from '@/components/inventory-transfers-page'
import Phase1ManagementPage from '@/components/phase1-management-page'
import CustomersManagementPage from '@/components/customers-management-page'
import SettingsManagementPage from '@/components/settings-management-page'
import PurchasesPage from '@/components/purchases-page'
import PosPage from '@/components/pos-page'
import EmployeesManagementPage from '@/components/employees-management-page'
import ExpensesPage from '@/components/expenses-page'
import ReportsPage from '@/components/reports-page'
import CashDrawerPage from '@/components/cash-drawer-page'

import { requireRedaContext } from '@/lib/reda-scope'
import {
  requireStorePinSession,
  type StorePinType,
} from '@/lib/store-section-pin'

import { getDashboardData } from '@/lib/dashboard-repository'
import { getEmployeesPageData } from '@/lib/employees-repository'
import { getExpensesPageData } from '@/lib/expenses-repository'
import { getCashDrawerPageData } from '@/lib/cash-drawer-repository'
import { getReportsPageData } from '@/lib/reports-repository'
import { getReturnsPageData } from '@/lib/returns-repository'
import { getSalesPageData } from '@/lib/sales-repository'
import { getInventoryCountsPageData } from '@/lib/inventory-counts-repository'
import { getInventoryTransfersPageData } from '@/lib/inventory-transfers-repository'
import { listCustomersWithNetPurchases } from '@/lib/customers-summary-repository'

import {
  getDokkanStoreSettings,
  listDokkanAuditEvents,
  listDokkanCustomers,
  listDokkanProductInventory,
  listDokkanPosCatalog,
  listDokkanStores,
  listDokkanSuppliers,
  listDokkanPurchases,
  listDokkanPurchaseCatalog,
} from '@/lib/dokkan-repository'

const valid = [
  'dashboard',
  'stores',
  'products',
  'inventory',
  'inventory-counts',
  'pos',
  'sales',
  'purchases',
  'suppliers',
  'transfers',
  'returns',
  'customers',
  'expenses',
  'cash-drawer',
  'reports',
  'employees',
  'audit-log',
  'settings',
]

const PIN_PROTECTED_SECTIONS: Record<string, StorePinType> = {
  products: 'inventory',
  inventory: 'inventory',
  'inventory-counts': 'inventory',
  transfers: 'inventory',

  stores: 'owner',
  sales: 'owner',
  purchases: 'owner',
  suppliers: 'owner',
  returns: 'owner',
  customers: 'owner',
  expenses: 'owner',
  reports: 'owner',
  employees: 'owner',
  'audit-log': 'owner',
}

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string[] }>
}) {
  const { slug } = await params
  const type = slug?.[0]

  if (!type || !valid.includes(type)) {
    notFound()
  }

  const reda = await requireRedaContext()

  // درج النقدية مخصص لمالك المتجر والمدير فقط.
  // هذا الفحص يحمي المسار المباشر، بالإضافة إلى حماية Server Actions.
  if (
    type === 'cash-drawer' &&
    !['owner', 'manager'].includes(reda.membership.role ?? '')
  ) {
    notFound()
  }

  const requiredPinType = PIN_PROTECTED_SECTIONS[type]

  if (requiredPinType) {
    try {
      await requireStorePinSession(reda, requiredPinType)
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
            type={type}
            user={user}
            content={
              <StoreSectionPinPrompt
                pinType={requiredPinType}
              />
            }
          />
        )
      }

      throw error
    }
  }

  const user = {
    displayName:
      reda.membership.display_name ||
      reda.user.user_metadata?.display_name ||
      reda.user.email ||
      'مستخدم',
    role: reda.membership.role || null,
    storeName: reda.storeName,
  }

  if (type === 'cash-drawer') {
    const data = await getCashDrawerPageData()

    return (
      <DokkanApp
        type={type}
        user={user}
        content={
          <CashDrawerPage
            branches={data.branches}
            initialBranchId={data.initialBranchId}
            initialSnapshot={data.initialSnapshot}
          />
        }
      />
    )
  }

  if (type === 'suppliers' && slug[1]) {
    return (
      <DokkanApp
        type={type}
        user={user}
        content={
          <SupplierStatementPage
            supplierId={slug[1]}
            storeId={reda.storeId}
          />
        }
      />
    )
  }

  if (type === 'dashboard') {
    const data = await getDashboardData()

    return (
      <DokkanApp
        type={type}
        user={user}
        content={<DashboardPage data={data} />}
      />
    )
  }

  if (type === 'transfers') {
    const data = await getInventoryTransfersPageData()

    return (
      <DokkanApp
        type={type}
        user={user}
        content={
          <InventoryTransfersPage
            role={data.role}
            branches={data.branches}
            products={data.products}
            movements={data.movements}
            transfers={data.transfers}
          />
        }
      />
    )
  }

  if (type === 'returns') {
    const data = await getReturnsPageData()

    return (
      <DokkanApp
        type={type}
        user={user}
        content={
          <ReturnsManagementPage
            sales={data.sales}
            returns={data.returns}
            userRole={reda.membership.role ?? null}
            exchangeProducts={data.exchangeProducts}
            exchangeSettlements={data.exchangeSettlements}
          />
        }
      />
    )
  }

  if (type === 'stores') {
    const stores = await listDokkanStores()

    return (
      <DokkanApp
        type={type}
        user={user}
        content={
          <StoresPage
            initialStores={(stores ?? []).map((store) => ({
              ...store,
              dokkan_branches: Array.isArray(store.dokkan_branches)
                ? store.dokkan_branches
                : [],
            }))}
          />
        }
      />
    )
  }

  if (type === 'employees') {
    const data = await getEmployeesPageData()

    return (
      <DokkanApp
        type={type}
        user={user}
        content={
          <EmployeesManagementPage
            storeId={data.storeId}
            initialEmployees={data.employees}
            branches={data.branches}
            isManager={reda.membership.role === 'manager'}
          />
        }
      />
    )
  }

  if (type === 'expenses') {
    const data = await getExpensesPageData()

    return (
      <DokkanApp
        type={type}
        user={user}
        content={
          <ExpensesPage
            branches={data.branches}
            initialExpenses={data.expenses}
          />
        }
      />
    )
  }

  if (type === 'reports') {
    const data = await getReportsPageData()

    return (
      <DokkanApp
        type={type}
        user={user}
        content={<ReportsPage {...data} />}
      />
    )
  }

  if (type === 'products' || type === 'inventory') {
    const storeId = reda.storeId
    const data = await listDokkanProductInventory(storeId)

    return (
      <DokkanApp
        type={type}
        user={user}
        content={
          <ProductInventoryPage
            mode={type}
            initialData={{
              ...data,
              movements: data.movements.map((movement) => ({
                ...movement,
                quantity: Number(movement.quantity),
              })),
            }}
            storeIds={[storeId]}
            canViewCost={reda.membership.role === 'owner'}
          />
        }
      />
    )
  }

  if (type === 'inventory-counts') {
    const data = await getInventoryCountsPageData()

    return (
      <DokkanApp
        type={type}
        user={user}
        content={
          <InventoryCountsPage
            storeId={data.storeId}
            counts={data.counts}
            branches={data.branches}
            products={data.products}
            canApprove={data.canApprove}
          />
        }
      />
    )
  }

  if (type === 'pos') {
    const storeId = reda.storeId

    const [data, customers, settings] = await Promise.all([
      listDokkanPosCatalog(storeId),
      listDokkanCustomers(storeId),
      getDokkanStoreSettings(storeId),
    ])

    return (
      <DokkanApp
        type={type}
        user={user}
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
  }

  if (type === 'customers') {
    const storeId = reda.storeId
    const customers = await listCustomersWithNetPurchases(storeId)

    return (
      <DokkanApp
        type={type}
        user={user}
        content={
          <CustomersManagementPage
            storeId={storeId}
            initialCustomers={customers}
          />
        }
      />
    )
  }

  if (
    type === 'suppliers' ||
    type === 'settings' ||
    type === 'audit-log'
  ) {
    const storeId = reda.storeId

    const [suppliers, settings, audit] = await Promise.all([
      type === 'suppliers'
        ? listDokkanSuppliers(storeId)
        : Promise.resolve([]),

      type === 'settings'
        ? getDokkanStoreSettings(storeId)
        : Promise.resolve(null),

      type === 'audit-log'
        ? listDokkanAuditEvents(storeId)
        : Promise.resolve([]),
    ])

    return (
      <DokkanApp
        type={type}
        user={user}
        content={
          type === 'settings' ? (
            <SettingsManagementPage
              storeId={storeId}
              initial={settings}
            />
          ) : (
            <Phase1ManagementPage
              type={type}
              storeId={storeId}
              initialSuppliers={suppliers}
              initialSettings={settings}
              initialAudit={audit}
            />
          )
        }
      />
    )
  }

  if (type === 'sales') {
    const data = await getSalesPageData()

    return (
      <DokkanApp
        type={type}
        user={user}
        content={
          <SalesPage
            initialSales={data.sales}
            initialTotalCount={data.totalCount}
            initialPage={data.page}
            initialTotalPages={data.totalPages}
            initialBranches={data.branches}
          />
        }
      />
    )
  }

  if (type === 'purchases') {
    const storeId = reda.storeId

    const [purchases, catalog] = await Promise.all([
      listDokkanPurchases(storeId),
      listDokkanPurchaseCatalog(storeId),
    ])

    return (
      <DokkanApp
        type={type}
        user={user}
        content={
          <PurchasesPage
            storeId={storeId}
            initialPurchases={purchases}
            catalog={catalog}
          />
        }
      />
    )
  }

  return (
    <DokkanApp
      type={type}
      user={user}
    />
  )
}
