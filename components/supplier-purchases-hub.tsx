'use client'

import { useState, type ReactNode } from 'react'

type Props = {
  suppliersContent: ReactNode
  purchasesContent: ReactNode
  initialTab?: 'suppliers' | 'purchases'
}

const tabs = [
  { id: 'suppliers' as const, label: 'الموردون', description: 'إدارة الموردين وبياناتهم' },
  { id: 'purchases' as const, label: 'فواتير المشتريات', description: 'إنشاء الفواتير والاستلام والمدفوعات' },
]

export default function SupplierPurchasesHub({
  suppliersContent,
  purchasesContent,
  initialTab = 'suppliers',
}: Props) {
  const [activeTab, setActiveTab] = useState<'suppliers' | 'purchases'>(initialTab)

  return (
    <section dir="rtl" className="space-y-5">
      <header className="rounded-2xl border border-[#d8eeee] bg-gradient-to-l from-[#e8f8f6] to-white p-5 shadow-sm">
        <p className="text-sm font-bold text-[#0d9488]">دورة التوريد</p>
        <h1 className="mt-1 text-2xl font-extrabold text-[#123047]">الموردون والمشتريات</h1>
        <p className="mt-2 text-sm leading-6 text-[#526777]">
          إدارة الموردين وفواتير التوريد والاستلام والمدفوعات من مساحة واحدة، مع الاحتفاظ بكل العمليات الحالية.
        </p>
      </header>

      <nav aria-label="أقسام الموردين والمشتريات" className="grid grid-cols-2 gap-3">
        {tabs.map((tab) => {
          const selected = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              aria-pressed={selected}
              className={`rounded-2xl border p-4 text-right transition ${
                selected
                  ? 'border-[#0d9488] bg-[#e8f8f6] shadow-sm'
                  : 'border-[#e2e8f0] bg-white hover:border-[#9bd8d2]'
              }`}
            >
              <span className={`block text-base font-extrabold ${selected ? 'text-[#0f766e]' : 'text-[#183449]'}`}>
                {tab.label}
              </span>
              <span className="mt-1 block text-xs leading-5 text-[#64748b]">{tab.description}</span>
            </button>
          )
        })}
      </nav>

      <div>{activeTab === 'suppliers' ? suppliersContent : purchasesContent}</div>
    </section>
  )
}
