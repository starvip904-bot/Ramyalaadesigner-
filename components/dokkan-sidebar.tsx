
'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { LucideIcon } from 'lucide-react'
import {
  LayoutDashboard,
  Store,
  Package,
  ShoppingCart,
  ReceiptText,
  Truck,
  Users,
  WalletCards,
  BarChart3,
  UserCog,
  CreditCard,
  ArrowLeftRight,
  RotateCcw,
  ClipboardList,
  Sparkles,
  Settings2,
  Wallet,
  CircleDollarSign,
  LockKeyhole,
  X,
} from 'lucide-react'

type NavItem = {
  label: string
  href: string
  icon: LucideIcon
  section?: string
  roles?: string[]
  protected?: boolean
}

type NavGroup = {
  title: string
  items: NavItem[]
}

const navGroups: NavGroup[] = [
  {
    title: 'الرئيسية',
    items: [
      {
        label: 'لوحة التحكم',
        href: '/dashboard',
        icon: LayoutDashboard,
      },
    ],
  },
  {
    title: 'إدارة البضاعة',
    items: [
      {
        label: 'قائمة المنتجات',
        href: '/inventory',
        icon: Package,
        section: 'المنتجات والمخزون',
        protected: true,
      },
      {
        label: 'الجرد',
        href: '/inventory-counts',
        icon: ClipboardList,
        section: 'المنتجات والمخزون',
        protected: true,
      },
      {
        label: 'التحويلات بين الفروع',
        href: '/transfers',
        icon: ArrowLeftRight,
        section: 'المنتجات والمخزون',
        protected: true,
      },
      {
        label: 'الموردون والمشتريات',
        href: '/purchases',
        icon: Truck,
        section: 'الموردون والمشتريات',
        protected: true,
      },
    ],
  },
  {
    title: 'المبيعات وخدمة العملاء',
    items: [
      {
        label: 'نقطة البيع',
        href: '/pos',
        icon: ShoppingCart,
        protected: true,
      },
      {
        label: 'المبيعات والفواتير',
        href: '/sales',
        icon: ReceiptText,
        protected: true,
      },
      {
        label: 'المرتجعات والاستبدال',
        href: '/returns',
        icon: RotateCcw,
        protected: true,
      },
      {
        label: 'العملاء',
        href: '/customers',
        icon: Users,
        protected: true,
      },
    ],
  },
  {
    title: 'إدارة المتجر',
    items: [
      {
        label: 'المتاجر والفروع',
        href: '/stores',
        icon: Store,
        protected: true,
      },
      {
        label: 'الموظفون والصلاحيات',
        href: '/employees',
        icon: UserCog,
        protected: true,
      },
    ],
  },
  {
    title: 'التقارير والمتابعة',
    items: [
      {
        label: 'درج النقدية وإغلاق اليوم',
        href: '/cash-drawer',
        icon: Wallet,
        roles: ['owner', 'manager'],
        protected: true,
      },
      {
        label: 'التقارير والأرباح',
        href: '/reports',
        icon: BarChart3,
        protected: true,
      },
      {
        label: 'سجل العمليات',
        href: '/audit-log',
        icon: ClipboardList,
        protected: true,
      },
      {
        label: 'المصروفات',
        href: '/expenses',
        icon: WalletCards,
        protected: true,
      },
    ],
  },
  {
    title: 'الإعدادات والاشتراك',
    items: [
      {
        label: 'إعدادات المتجر والفواتير',
        href: '/settings',
        icon: Settings2,
        protected: true,
      },
      {
        label: 'اشتراكي وخطتي',
        href: '/subscription',
        icon: CreditCard,
        protected: true,
      },
      {
        label: 'الخطط والأسعار',
        href: '/pricing',
        icon: Sparkles,
      },
    ],
  },
]

type DokkanSidebarProps = {
  mobile?: boolean
  onClose?: () => void
  user: {
    storeName: string | null
    role: string | null
  }
}

function isActivePath(pathname: string, href: string) {
  if (href === '/inventory') {
    return (
      pathname === '/inventory' ||
      pathname === '/products' ||
      pathname.startsWith('/inventory/') ||
      pathname.startsWith('/products/')
    )
  }

  return pathname === href || pathname.startsWith(`${href}/`)
}

export default function DokkanSidebar({
  mobile = false,
  onClose,
  user,
}: DokkanSidebarProps) {
  const pathname = usePathname()

  const visibleGroups = navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          !item.roles || item.roles.includes(user.role ?? '')
      ),
    }))
    .filter((group) => group.items.length > 0)

  return (
    <aside
      className={`${
        mobile
          ? 'fixed inset-y-0 right-0 z-50 w-[min(21rem,88vw)] shadow-2xl'
          : 'sticky top-0 hidden h-screen w-72 shrink-0 border-l border-[var(--line)] lg:block'
      } bg-[var(--sidebar)] text-[var(--foreground)]`}
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="shrink-0 border-b border-[var(--line)] px-5 py-5">
          <div className="flex items-center justify-between gap-3">
            <Link
              href="/dashboard"
              onClick={onClose}
              className="flex min-w-0 items-center gap-3"
            >
              <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--navy)] text-xl font-extrabold text-white shadow-sm">
                د
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xl font-extrabold tracking-tight text-[var(--navy)]">
                    دكان
                  </span>
                  <span className="text-sm font-bold text-[var(--brand)]">
                    Dokkan
                  </span>
                </div>

                <p className="mt-0.5 text-xs text-[var(--muted)]">
                  نظام إدارة متجرك
                </p>
              </div>
            </Link>

            {mobile && (
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق القائمة"
                className="flex size-10 shrink-0 items-center justify-center rounded-xl text-[var(--muted)] transition hover:bg-[var(--surface-secondary)]"
              >
                <X size={20} />
              </button>
            )}
          </div>

          <div className="mt-5 rounded-2xl border border-[var(--line)] bg-[var(--surface-secondary)] p-3">
            <div className="flex items-center gap-2">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand)]">
                <Store size={18} />
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-medium text-[var(--muted)]">
                  المتجر الحالي
                </p>

                <p className="mt-1 truncate text-sm font-bold text-[var(--foreground)]">
                  {user.storeName || 'لم يتم تحديد متجر'}
                </p>
              </div>

              <span
                className="size-2 shrink-0 rounded-full bg-emerald-500"
                aria-label="المتجر محدد"
              />
            </div>
          </div>
        </div>

        <nav
          aria-label="القائمة الرئيسية"
          className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-4"
        >
          <div className="space-y-5">
            {visibleGroups.map((group, groupIndex) => (
              <section key={group.title}>
                <div className="mb-2 flex items-center gap-2 px-3">
                  <span className="h-px w-3 rounded-full bg-[var(--brand)] opacity-60" />

                  <h2 className="text-[11px] font-extrabold tracking-wide text-[var(--muted)]">
                    {group.title}
                  </h2>
                </div>

                <div className="space-y-1">
                  {group.items.map(
                    (
                      {
                        label,
                        href,
                        icon: Icon,
                        section,
                        protected: isProtected,
                      },
                      itemIndex
                    ) => {
                      const active = isActivePath(pathname, href)

                      const previousSection =
                        itemIndex > 0
                          ? group.items[itemIndex - 1].section
                          : undefined

                      return (
                        <div key={href} className="contents">
                          {section && section !== previousSection && (
                            <h3 className="px-3 pb-1 pt-3 text-[11px] font-extrabold text-[var(--brand)]">
                              {section}
                            </h3>
                          )}

                          <Link
                            href={href}
                            onClick={onClose}
                            aria-current={active ? 'page' : undefined}
                            aria-label={
                              isProtected
                                ? `${label} - قسم محمي برمز PIN`
                                : label
                            }
                            className={`group relative flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all duration-150 ${
                              active
                                ? 'bg-[var(--brand-soft)] font-extrabold text-[var(--brand)] shadow-sm'
                                : 'font-semibold text-[var(--muted-strong)] hover:bg-[var(--surface-secondary)] hover:text-[var(--brand)]'
                            }`}
                          >
                            {active && (
                              <span
                                aria-hidden="true"
                                className="absolute right-0 top-2 bottom-2 w-1 rounded-l-full bg-[var(--brand)]"
                              />
                            )}

                            <span
                              className={`flex size-9 shrink-0 items-center justify-center rounded-xl transition-colors ${
                                active
                                  ? 'bg-[var(--surface)] text-[var(--brand)]'
                                  : 'bg-transparent text-[var(--muted)] group-hover:bg-[var(--surface)] group-hover:text-[var(--brand)]'
                              }`}
                            >
                              <Icon
                                size={19}
                                strokeWidth={active ? 2.4 : 2}
                              />
                            </span>

                            <span className="min-w-0 flex-1 leading-5">
                              {label}
                            </span>

                            {isProtected && (
                              <LockKeyhole
                                size={15}
                                className="shrink-0 text-[var(--muted)]"
                                aria-hidden="true"
                              />
                            )}
                          </Link>
                        </div>
                      )
                    }
                  )}
                </div>

                {groupIndex < visibleGroups.length - 1 && (
                  <div className="mx-3 mt-4 border-b border-[var(--line)] opacity-60" />
                )}
              </section>
            ))}
          </div>
        </nav>

        <div className="shrink-0 border-t border-[var(--line)] p-4">
          <Link
            href="/subscription"
            onClick={onClose}
            className="group block rounded-2xl border border-[var(--line)] bg-[var(--surface-secondary)] p-3 transition hover:border-[var(--brand)] hover:bg-[var(--brand-soft)]"
          >
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-xl bg-[var(--surface)] text-[var(--brand)]">
                <CircleDollarSign size={18} />
              </span>

              <div className="min-w-0">
                <p className="text-sm font-extrabold text-[var(--foreground)]">
                  باقتك واشتراكك
                </p>

                <p className="mt-0.5 text-[11px] text-[var(--muted)]">
                  إدارة تفاصيل الخطة
                </p>
              </div>
            </div>
          </Link>

          <p className="mt-3 text-center text-[11px] font-medium text-[var(--muted)]">
            دكان | Dokkan
          </p>
        </div>
      </div>
    </aside>
  )
}
