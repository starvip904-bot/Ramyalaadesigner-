
import Link from 'next/link'
import { redirect } from 'next/navigation'
import {
  Activity,
  Building2,
  CreditCard,
  ShieldCheck,
  Wallet,
  Users,
} from 'lucide-react'
import { requirePlatformOwner } from '@/lib/tenant-context'

const navigationItems = [
  {
    label: 'نظرة عامة',
    href: '/platform',
    icon: Activity,
  },
  {
    label: 'إدارة المتاجر',
    href: '/platform/stores',
    icon: Building2,
  },
  {
    label: 'إدارة المشتركين',
    href: '/platform/subscribers',
    icon: Users,
  },
  {
    label: 'الخطط والأسعار',
    href: '/platform/plans',
    icon: Wallet,
  },
  {
    label: 'طلبات الاشتراك',
    href: '/platform/subscription-requests',
    icon: CreditCard,
  },
]

export default async function PlatformLayout({
  children,
}: {
  children: React.ReactNode
}) {
  try {
    await requirePlatformOwner()
  } catch {
    redirect('/platform-access')
  }

  return (
    <div
      dir="rtl"
      className="min-h-screen bg-[#f5f7fb] text-slate-950"
    >
      <div className="mx-auto flex max-w-[1800px] flex-col gap-5 p-3 sm:p-5 md:flex-row md:items-start md:gap-6 md:p-6">
        <aside className="w-full shrink-0 md:sticky md:top-5 md:w-[250px]">
          <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm md:flex md:max-h-[calc(100vh-40px)] md:flex-col md:p-5">
            <Link
              href="/platform"
              className="mb-5 flex items-center gap-3"
            >
              <span className="flex size-11 items-center justify-center rounded-2xl bg-slate-950 text-white">
                <ShieldCheck size={23} />
              </span>

              <span>
                <span className="block text-lg font-extrabold">
                  DOKKAN
                </span>
                <span className="block text-xs text-slate-500">
                  إدارة المنصة
                </span>
              </span>
            </Link>

            <p className="mb-3 hidden px-2 text-[11px] font-bold text-slate-400 md:block">
              القائمة الرئيسية
            </p>

            <nav className="flex gap-2 overflow-x-auto pb-1 md:flex-col md:overflow-visible">
              {navigationItems.map((item) => {
                const Icon = item.icon

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="flex shrink-0 items-center gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-3 text-xs font-bold text-slate-700 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 md:border-transparent md:bg-transparent md:text-sm"
                  >
                    <Icon size={18} />
                    {item.label}
                  </Link>
                )
              })}
            </nav>

            <div className="mt-5 hidden rounded-2xl bg-slate-950 p-4 text-white md:block">
              <div className="flex items-center gap-2 text-sm font-bold">
                <ShieldCheck size={17} className="text-emerald-400" />
                مالك المنصة
              </div>

              <p className="mt-2 text-xs leading-6 text-slate-300">
                تحكم مركزي في منصة دكان وإدارتها.
              </p>
            </div>

            <p className="mt-auto hidden pt-6 text-center text-[10px] text-slate-400 md:block">
              DOKKAN PLATFORM
            </p>
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          {children}
        </div>
      </div>
    </div>
  )
}
