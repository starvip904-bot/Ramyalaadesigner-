'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'

type SupplierOption = {
  id: string
  name: string
}

type TabId = 'suppliers' | 'product-links' | 'purchases' | 'statements'

type Props = {
  suppliersContent: ReactNode
  purchasesContent: ReactNode
  suppliers: SupplierOption[]
  initialTab?: TabId
}

const tabs: { id: TabId; label: string; description: string }[] = [
  { id: 'suppliers', label: 'الموردون', description: 'إضافة الموردين وتعديل بياناتهم وأرشفتهم' },
  { id: 'product-links', label: 'ربط المنتجات', description: 'إدارة الموردين وتكلفة التوريد لكل منتج' },
  { id: 'purchases', label: 'فواتير المشتريات', description: 'إنشاء الفواتير والاستلام ومتابعة الدفعات' },
  { id: 'statements', label: 'كشوف الحساب', description: 'مراجعة حساب كل مورد وحركاته' },
]

export default function SupplierPurchasesHub({
  suppliersContent,
  purchasesContent,
  suppliers,
  initialTab = 'suppliers',
}: Props) {
  const [activeTab, setActiveTab] = useState<TabId>(initialTab)

  return (
    <section dir="rtl" className="space-y-5">
      <header className="rounded-2xl border border-[#d8eeee] bg-gradient-to-l from-[#e8f8f6] to-white p-5 shadow-sm">
        <p className="text-sm font-bold text-[#0d9488]">دورة التوريد</p>
        <h1 className="mt-1 text-2xl font-extrabold text-[#123047]">الموردون والمشتريات</h1>
        <p className="mt-2 text-sm leading-6 text-[#526777]">
          دورة مترابطة تبدأ ببيانات المورد وربط المنتجات وتكلفة التوريد، ثم فواتير الشراء والاستلام، وتنتهي بمتابعة الدفعات وكشف الحساب.
        </p>
      </header>

      <nav aria-label="أقسام الموردين والمشتريات" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {tabs.map((tab) => {
          const selected = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              aria-pressed={selected}
              className={`rounded-xl border p-3 text-right transition sm:p-4 ${
                selected
                  ? 'border-[#0d9488] bg-[#e8f8f6] shadow-sm'
                  : 'border-[#e2e8f0] bg-white hover:border-[#9bd8d2]'
              }`}
            >
              <span className={`block text-sm font-extrabold sm:text-base ${selected ? 'text-[#0f766e]' : 'text-[#183449]'}`}>
                {tab.label}
              </span>
              <span className="mt-1 block text-xs leading-5 text-[#64748b]">{tab.description}</span>
            </button>
          )
        })}
      </nav>

      {activeTab === 'suppliers' && <div>{suppliersContent}</div>}
      {activeTab === 'purchases' && <div>{purchasesContent}</div>}

      {activeTab === 'product-links' && (
        <section className="rounded-2xl border border-[#dcebe9] bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-lg font-extrabold text-[#173449]">ربط المنتجات بالموردين وتكلفة التوريد</h2>
          <p className="mt-2 text-sm leading-7 text-[#64748b]">
            من إدارة المنتجات يمكنك فتح بيانات كل منتج ثم ربط المتغير بالمورد أو أكثر، وتحديد تكلفة التوريد والمورد الافتراضي. ستظهر هذه الروابط وتكاليفها عند إنشاء فاتورة شراء.
          </p>
          <div className="mt-4 rounded-xl bg-[#f4faf9] p-4 text-sm leading-6 text-[#45616d]">
            يتطلب فتح إدارة المنتجات رمز حماية المخزون. لا يتم تغيير أي ربط أو تكلفة بمجرد فتح هذا القسم.
          </div>
          <Link
            href="/products"
            className="mt-5 inline-flex items-center justify-center rounded-xl bg-[#0d9488] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#0f766e]"
          >
            فتح إدارة المنتجات وربط الموردين
          </Link>
        </section>
      )}

      {activeTab === 'statements' && (
        <section className="rounded-2xl border border-[#e2e8f0] bg-white p-4 shadow-sm sm:p-6">
          <div className="mb-4">
            <h2 className="text-lg font-extrabold text-[#173449]">كشوف حساب الموردين</h2>
            <p className="mt-1 text-sm leading-6 text-[#64748b]">
              اختر المورد لعرض فواتيره وإجمالي المدفوع والمتبقي وسجل الدفعات. تسجيل الدفعات يظل خاضعًا لرمز PIN المالك.
            </p>
          </div>
          {suppliers.length ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {suppliers.map((supplier) => (
                <article key={supplier.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e5edf0] p-4">
                  <strong className="text-sm text-[#173449]">{supplier.name}</strong>
                  <Link
                    href={`/suppliers/${supplier.id}`}
                    className="rounded-lg border border-[#0d9488] px-3 py-2 text-xs font-bold text-[#0f766e] hover:bg-[#e8f8f6]"
                  >
                    فتح كشف الحساب
                  </Link>
                </article>
              ))}
            </div>
          ) : (
            <p className="rounded-xl bg-[#f8fafc] p-5 text-center text-sm text-[#64748b]">لا توجد موردون لعرض كشوف حسابهم. أضف موردًا أولًا من تبويب الموردين.</p>
          )}
        </section>
      )}
    </section>
  )
}
