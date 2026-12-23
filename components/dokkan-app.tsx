'use client'

import { useState } from 'react'
import DokkanSidebar from '@/components/dokkan-sidebar'
import ThemeToggle from '@/components/theme-toggle'
import MobileBottomNav from '@/components/mobile-bottom-nav'
import LogoutButton from '@/components/auth/logout-button'
import {
  Menu,
  Search,
} from 'lucide-react'

type DokkanUser = {
  displayName: string
  role: string | null
  storeName: string | null
}

type PageMeta = {
  title: string
  desc: string
}

const pageMeta: Record<string, PageMeta> = {
  dashboard: {
    title: 'نظرة عامة',
    desc: 'تابع أداء متجرك اليوم',
  },
  stores: {
    title: 'المتاجر والفروع',
    desc: 'إدارة متاجرك وفروعك من مكان واحد',
  },
  products: {
    title: 'المنتجات',
    desc: 'إدارة المنتجات والتصنيفات والمتغيرات',
  },
  inventory: {
    title: 'المخزون',
    desc: 'إدارة الأرصدة وحركات المخزون',
  },
  'inventory-counts': {
    title: 'الجرد',
    desc: 'إنشاء الجرد ومراجعة الفروق واعتماد التسويات',
  },
  pos: {
    title: 'نقطة البيع',
    desc: 'إنشاء فواتير البيع وإتمام عمليات الدفع',
  },
  sales: {
    title: 'المبيعات والفواتير',
    desc: 'مراجعة عمليات البيع والفواتير',
  },
  purchases: {
    title: 'المشتريات',
    desc: 'إدارة التوريد وفواتير الموردين',
  },
  suppliers: {
    title: 'الموردون',
    desc: 'إدارة الموردين وحساباتهم',
  },
  customers: {
    title: 'العملاء',
    desc: 'إدارة بيانات العملاء وسجل تعاملاتهم',
  },
  expenses: {
    title: 'المصروفات',
    desc: 'متابعة مصروفات وتشغيل المتجر',
  },
  'cash-drawer': {
    title: 'درج النقدية وإغلاق اليوم',
    desc: 'متابعة حركة النقدية ومطابقة رصيد الدرج وإغلاق يوم العمل',
  },
  reports: {
    title: 'التقارير والأرباح',
    desc: 'تقارير المبيعات والمخزون والأداء',
  },
  employees: {
    title: 'الموظفون والصلاحيات',
    desc: 'إدارة فريق العمل وصلاحيات الوصول',
  },
  transfers: {
    title: 'التحويلات بين الفروع',
    desc: 'نقل المخزون بين فروع المتجر',
  },
  returns: {
    title: 'المرتجعات والاستبدال',
    desc: 'إدارة المرتجعات وطلبات الاستبدال',
  },
  'audit-log': {
    title: 'سجل العمليات',
    desc: 'متابعة التغييرات والحركات على النظام',
  },
  settings: {
    title: 'إعدادات المتجر والفواتير',
    desc: 'إعدادات المتجر والفواتير والهوية',
  },
  subscription: {
    title: 'اشتراكي وخطتي',
    desc: 'إدارة الاشتراك ومتابعة حدود الخطة',
  },
  pricing: {
    title: 'الخطط والأسعار',
    desc: 'مراجعة الخطط والإضافات المتاحة',
  },
}

const roleLabels: Record<string, string> = {
  owner: 'مالك المتجر',
  admin: 'مسؤول',
  manager: 'مدير',
  cashier: 'كاشير',
  stock_manager: 'مدير المخزون',
  viewer: 'مشاهد',
}

function Header({
  meta,
  user,
  onMenu,
}: {
  meta: PageMeta
  user: DokkanUser
  onMenu: () => void
}) {
  const displayName = user.displayName?.trim() || 'مستخدم'
  const role = user.role || ''

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--surface)]/95 px-3 py-3 backdrop-blur-xl sm:px-5 md:px-8">
      <div className="flex min-h-10 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            aria-label="فتح القائمة الجانبية"
            onClick={onMenu}
            className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-[var(--line)] text-[var(--foreground)] transition hover:bg-[var(--surface-secondary)] lg:hidden"
          >
            <Menu size={20} />
          </button>

          <div className="min-w-0">
            <h1 className="truncate text-base font-extrabold text-[var(--foreground)] sm:text-lg md:text-xl">
              {meta.title}
            </h1>

            <p className="mt-1 hidden truncate text-xs text-[var(--muted)] sm:block">
              {meta.desc}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <div className="hidden sm:block">
            <ThemeToggle />
          </div>

          <button
            type="button"
            disabled
            title="البحث غير متاح حاليًا"
            aria-label="البحث غير متاح حاليًا"
            className="hidden size-10 cursor-not-allowed items-center justify-center rounded-xl border border-[var(--line)] text-[var(--muted)] opacity-50 sm:flex"
          >
            <Search size={18} />
          </button>

          <div className="flex min-w-0 items-center gap-2">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--brand-soft)] text-sm font-extrabold text-[var(--brand)]">
              {displayName.charAt(0)}
            </div>

            <div className="hidden min-w-0 text-right md:block">
              <p className="max-w-36 truncate text-xs font-bold text-[var(--foreground)]">
                {displayName}
              </p>

              <p className="mt-1 text-[10px] text-[var(--muted)]">
                {roleLabels[role] || 'مستخدم'}
              </p>
            </div>
          </div>

          <div className="h-8 w-px bg-[var(--line)]" />

          <LogoutButton compact />
        </div>
      </div>

      <div className="mt-3 flex justify-end sm:hidden">
        <ThemeToggle />
      </div>
    </header>
  )
}

export default function DokkanApp({
  type,
  user,
  content,
}: {
  type: string
  user: DokkanUser
  content?: React.ReactNode
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  const meta = pageMeta[type] || {
    title: 'دكان',
    desc: 'إدارة متجرك بذكاء',
  }

  return (
    <div
      dir="rtl"
      className="flex min-h-screen bg-[var(--background)] text-[var(--foreground)]"
    >
      <DokkanSidebar user={user} />

      {mobileMenuOpen && (
        <>
          <button
            type="button"
            aria-label="إغلاق القائمة الجانبية"
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px] lg:hidden"
          />

          <DokkanSidebar
            mobile
            onClose={() => setMobileMenuOpen(false)}
            user={user}
          />
        </>
      )}

      <div className="min-w-0 flex-1">
        <Header
          meta={meta}
          user={user}
          onMenu={() => setMobileMenuOpen(true)}
        />

        <main className="mx-auto min-h-[calc(100vh-5rem)] max-w-[1600px] p-3 pb-28 sm:p-5 md:p-8 md:pb-10">
          {content ?? (
            <section className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-6 text-center shadow-[var(--shadow-card)]">
              <h2 className="text-lg font-extrabold text-[var(--foreground)]">
                {meta.title}
              </h2>

              <p className="mt-2 text-sm leading-7 text-[var(--muted)]">
                لا توجد بيانات لعرضها في هذه الصفحة حاليًا.
              </p>
            </section>
          )}
        </main>

        <MobileBottomNav role={user.role} />
      </div>
    </div>
  )
}