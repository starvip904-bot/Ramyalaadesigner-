import { redirect } from 'next/navigation'
import {
  BarChart3,
  Boxes,
  ClipboardList,
  Receipt,
  ShoppingCart,
  Users,
  Wallet,
} from 'lucide-react'

import ManagerLogoutButton from '@/components/manager-logout-button'

import {
  managerHasPermission,
  requireManagerContext,
} from '@/lib/manager-context'

const permissionModules = [
  {
    key: 'pos_sales',
    title: 'نقطة البيع',
    description: 'صلاحية التعامل مع عمليات البيع.',
    icon: ShoppingCart,
  },
  {
    key: 'products_inventory',
    title: 'المنتجات والمخزون',
    description: 'صلاحية إدارة المنتجات وأرصدة المخزون.',
    icon: Boxes,
  },
  {
    key: 'purchases_suppliers',
    title: 'المشتريات والموردون',
    description: 'صلاحية متابعة التوريد والموردين.',
    icon: ClipboardList,
  },
  {
    key: 'inventory_counts_transfers',
    title: 'الجرد والتحويلات',
    description: 'صلاحية الجرد والتحويل بين الفروع.',
    icon: Boxes,
  },
  {
    key: 'returns',
    title: 'المرتجعات والاستبدال',
    description: 'صلاحية متابعة المرتجعات والاستبدال.',
    icon: Receipt,
  },
  {
    key: 'reports',
    title: 'التقارير',
    description: 'صلاحية الاطلاع على تقارير المتجر.',
    icon: BarChart3,
  },
  {
    key: 'expenses_cash',
    title: 'المصروفات والنقدية',
    description: 'صلاحية متابعة المصروفات والنقدية.',
    icon: Wallet,
  },
] as const

export default async function ManagerHomePage() {
  let context

  try {
    context = await requireManagerContext()
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'MANAGER_SESSION_REQUIRED'
    ) {
      redirect('/manager/login')
    }

    throw error
  }

  const availableModules = permissionModules.filter(
    (module) =>
      managerHasPermission(context, module.key)
  )

  return (
    <main
      dir="rtl"
      className="min-h-screen bg-[#F5F7FA] text-[#142B45]"
    >
      <header className="bg-[#142B45] px-4 py-5 text-white sm:px-8">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div>
            <p className="text-sm font-bold text-[#8FD8D0]">
              DOKKAN
            </p>

            <h1 className="mt-1 text-xl font-extrabold sm:text-2xl">
              لوحة مدير المتجر
            </h1>

            <p className="mt-1 text-sm text-white/70">
              إدارة العمل اليومي للمتجر
            </p>
          </div>

          <ManagerLogoutButton />
        </div>
      </header>

      <div className="mx-auto max-w-6xl space-y-6 p-4 py-7 sm:p-8">
        <section className="rounded-2xl border border-[#E1E8EE] bg-white p-5 shadow-[0_8px_28px_rgba(20,43,69,0.05)] sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-sm font-bold text-[#647789]">
                مرحبًا بك
              </p>

              <h2 className="mt-2 text-2xl font-extrabold">
                {context.managerName}
              </h2>

              <p className="mt-2 text-sm text-[#647789]">
                {context.storeName}
              </p>
            </div>

            <div className="rounded-xl bg-[#E3F4F2] px-4 py-3 text-sm font-bold text-[#117F80]">
              جلسة المدير مستقلة
            </div>
          </div>
        </section>

        <section>
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold">
                الفروع المسندة إليك
              </h2>

              <p className="mt-1 text-sm text-[#647789]">
                الفروع التي يسمح لك بإدارتها.
              </p>
            </div>

            <span className="rounded-lg bg-white px-3 py-2 text-sm font-extrabold text-[#159B9B]">
              {context.branches.length} فرع
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {context.branches.map((branch) => (
              <div
                key={branch.id}
                className="rounded-xl border border-[#E1E8EE] bg-white p-4"
              >
                <div className="flex items-center gap-3">
                  <div className="flex size-10 items-center justify-center rounded-xl bg-[#E3F4F2] text-[#159B9B]">
                    <Users size={20} />
                  </div>

                  <div>
                    <p className="font-bold">
                      {branch.name}
                    </p>

                    <p className="mt-1 text-xs text-[#647789]">
                      فرع نشط
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section>
          <div className="mb-4">
            <h2 className="text-lg font-extrabold">
              الصلاحيات الممنوحة لك
            </h2>

            <p className="mt-1 text-sm text-[#647789]">
              هذه الأقسام التي سمح لك مالك المتجر بالوصول إليها.
            </p>
          </div>

          {availableModules.length === 0 ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center">
              <h3 className="font-extrabold text-amber-900">
                لا توجد صلاحيات مفعلة
              </h3>

              <p className="mt-2 text-sm leading-7 text-amber-800">
                راجع مالك المتجر ليحدد الصلاحيات والفروع المسموح لك بإدارتها.
              </p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {availableModules.map((module) => {
                const Icon = module.icon

                const permission = context.permissions.find(
                  (item) => item.permissionKey === module.key
                )

                const allowedBranches =
                  context.branches.filter((branch) =>
                    permission?.branchIds.includes(branch.id)
                  )

                return (
                  <article
                    key={module.key}
                    className="rounded-2xl border border-[#E1E8EE] bg-white p-5 shadow-[0_8px_28px_rgba(20,43,69,0.04)]"
                  >
                    <div className="flex size-11 items-center justify-center rounded-xl bg-[#E3F4F2] text-[#159B9B]">
                      <Icon size={22} />
                    </div>

                    <h3 className="mt-4 font-extrabold">
                      {module.title}
                    </h3>

                    <p className="mt-2 text-sm leading-6 text-[#647789]">
                      {module.description}
                    </p>

                    <div className="mt-4 border-t border-[#E1E8EE] pt-3">
                      <p className="text-xs font-bold text-[#647789]">
                        الفروع المسموح بها
                      </p>

                      <p className="mt-2 text-sm font-bold text-[#159B9B]">
                        {allowedBranches
                          .map((branch) => branch.name)
                          .join('، ') || 'لا توجد فروع محددة'}
                      </p>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-[#E1E8EE] bg-white p-5">
          <h2 className="font-extrabold">
            تنبيه
          </h2>

          <p className="mt-2 text-sm leading-7 text-[#647789]">
            هذه الصفحة تعرض حساب المدير وفروعه وصلاحياته. سيتم ربط كل قسم بواجهات التشغيل والتحقق من صلاحياته قبل إتاحته للاستخدام.
          </p>
        </section>
      </div>
    </main>
  )
}