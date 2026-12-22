'use client'

import {
  useMemo,
  useState,
  useTransition,
  type InputHTMLAttributes,
  type ReactNode,
  type FormEvent,
} from 'react'
import {
  Edit3,
  Package,
  Plus,
  Search,
  Trash2,
  Printer,
  Boxes,
  Truck,
  History,
  Eye,
  Archive,
} from 'lucide-react'
import {
  createProductWithStockAction,
  saveProductWithVariantsAction,
  setVariantBranchStockAction,
  recordOpeningStockWithCostAction,
} from '@/app/actions/products'
import { saveProductWithSupplierAndVariantsAction } from '@/app/actions/product-supplier'
import VariantSupplierManager from '@/components/variant-supplier-manager'

type Variant = {
  id: string
  sku: string
  barcode: string | null
  size: string | null
  color: string | null
  price: number
  cost?: number | string
}

type Supplier = {
  id: string
  store_id: string
  name: string
  phone: string | null
  status: 'active' | 'inactive'
}

type Product = {
  id: string
  store_id: string
  supplier_id: string | null
  supplier: Supplier | null
  name: string
  category: string | null
  brand: string | null
  status: 'active' | 'inactive'
  dokkan_product_variants: Variant[]
}

type Branch = {
  id: string
  store_id: string
  name: string
  address: string | null
  status: 'active' | 'inactive'
}

type Movement = {
  id?: string
  branch_id: string
  product_variant_id: string
  movement_type: string
  quantity: number
  created_at?: string
}

type BranchStock = {
  branch_id: string
  product_variant_id: string
  quantity: number
}

type Props = {
  mode: 'products' | 'inventory'
  initialData: {
    products: Product[]
    branches: Branch[]
    movements: Movement[]
    suppliers: Supplier[]
    branchStock: BranchStock[]
  }
  storeIds: string[]
  canViewCost: boolean
}

type VariantDraft = {
  id?: string
  sku: string
  barcode: string
  size: string
  color: string
  price: number
  cost: number
}

type ProductForm = {
  storeId: string
  name: string
  category: string
  brand: string
  supplierId: string
  branchId: string
}

type StockEditor = {
  branchId: string
  variantId: string
  productName: string
  variantName: string
  currentQuantity: number
  isOpening: boolean
}

const emptyVariant = (): VariantDraft => ({
  sku: '',
  barcode: '',
  size: '',
  color: '',
  price: 0,
  cost: 0,
})

const movementLabels: Record<string, string> = {
  opening: 'رصيد افتتاحي',
  purchase: 'توريد مشتريات',
  sale: 'بيع',
  return: 'مرتجع',
  adjustment: 'تسوية مخزون',
  transfer_out: 'تحويل صادر',
  transfer_in: 'تحويل وارد',
  damage: 'تالف',
}

const EAN_L = [
  '0001101', '0011001', '0010011', '0111101', '0100011',
  '0110001', '0101111', '0111011', '0110111', '0001011',
]

const EAN_G = [
  '0100111', '0110011', '0011011', '0100001', '0011101',
  '0111001', '0000101', '0010001', '0001001', '0010111',
]

const EAN_R = [
  '1110010', '1100110', '1101100', '1000010', '1011100',
  '1001110', '1010000', '1000100', '1001000', '1110100',
]

const EAN_PARITY = [
  'LLLLLL',
  'LLGLGG',
  'LLGGLG',
  'LLGGGL',
  'LGLLGG',
  'LGGLLG',
  'LGGGLL',
  'LGLGLG',
  'LGLGGL',
  'LGGLGL',
]

function createBarcodeSvg(value: string) {
  if (!/^\d{13}$/.test(value)) {
    throw new Error('رقم الباركود غير صالح.')
  }

  const digits = value.split('').map(Number)
  const parity = EAN_PARITY[digits[0]]
  let bits = '101'

  for (let i = 1; i <= 6; i++) {
    bits += parity[i - 1] === 'L'
      ? EAN_L[digits[i]]
      : EAN_G[digits[i]]
  }

  bits += '01010'

  for (let i = 7; i <= 12; i++) {
    bits += EAN_R[digits[i]]
  }

  bits += '101'

  const bars = bits.split('').map((bit, index) => {
    if (bit !== '1') return ''

    const guard =
      index < 3 ||
      (index >= 45 && index < 50) ||
      index >= 92

    return `<rect x="${11 + index}" y="0" width="1" height="${guard ? 48 : 42}" />`
  }).join('')

  return `
    <svg xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 117 60" width="100%" height="100%">
      <rect width="117" height="60" fill="white"/>
      <g fill="black">${bars}</g>
      <text x="58.5" y="58" text-anchor="middle"
        font-family="Arial" font-size="8">${value}</text>
    </svg>
  `
}

function escapePrintText(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char] || char)
}

function printProductBarcodes(product: Product) {
  const variants = product.dokkan_product_variants.filter(
    (variant) => variant.barcode && /^\d{13}$/.test(variant.barcode)
  )

  if (!variants.length) {
    alert('لا توجد باركودات صالحة لهذا المنتج.')
    return
  }

  const popup = window.open('', '_blank', 'width=800,height=700')

  if (!popup) {
    alert('اسمح بفتح النوافذ المنبثقة حتى تتمكن من طباعة الباركود.')
    return
  }

  const labels = variants.map((variant) => {
    const details = [
      variant.sku,
      variant.size ? `المقاس: ${variant.size}` : '',
      variant.color ? `اللون: ${variant.color}` : '',
    ].filter(Boolean).join(' · ')

    return `
      <div class="label">
        <div class="name">${escapePrintText(product.name)}</div>
        <div class="details">${escapePrintText(details)}</div>
        <div class="barcode">${createBarcodeSvg(variant.barcode!)}</div>
      </div>
    `
  }).join('')

  popup.document.write(`
    <!doctype html>
    <html lang="ar" dir="rtl">
      <head>
        <meta charset="utf-8"/>
        <title>باركود المنتج</title>
        <style>
          @page { size: 50mm 30mm; margin: 1mm; }
          * { box-sizing: border-box; }
          body {
            margin: 0;
            padding: 0;
            font-family: Arial, sans-serif;
            color: #000;
          }
          .label {
            width: 48mm;
            height: 28mm;
            padding: 1mm;
            display: flex;
            flex-direction: column;
            justify-content: center;
            align-items: center;
            overflow: hidden;
            page-break-after: always;
          }
          .name {
            font-size: 10pt;
            font-weight: bold;
            margin-bottom: 1mm;
            max-width: 100%;
            text-align: center;
          }
          .details {
            font-size: 7pt;
            margin-bottom: 1mm;
            text-align: center;
          }
          .barcode { width: 46mm; height: 19mm; }
          @media screen {
            body { padding: 15px; }
            .label {
              border: 1px dashed #999;
              margin: 0 auto 15px;
            }
          }
        </style>
      </head>
      <body>${labels}</body>
    </html>
  `)

  popup.document.close()
  popup.focus()
  popup.print()
}function Field({
  label,
  ...props
}: {
  label: string
} & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex flex-col gap-2 text-sm font-semibold text-[#465260]">
      <span>{label}</span>
      <input
        {...props}
        className="w-full rounded-xl border border-[#e2e8f0] bg-white px-3 py-2.5 outline-none focus:border-[#0d9488]"
      />
    </label>
  )
}

function SelectField({
  label,
  value,
  onChange,
  children,
  required = false,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  children: ReactNode
  required?: boolean
}) {
  return (
    <label className="flex flex-col gap-2 text-sm font-semibold text-[#465260]">
      <span>{label}</span>
      <select
        required={required}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="w-full rounded-xl border border-[#e2e8f0] bg-white px-3 py-2.5 outline-none focus:border-[#0d9488]"
      >
        {children}
      </select>
    </label>
  )
}

function money(value: number) {
  return `${Number(value || 0).toLocaleString('ar-EG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ج.م`
}

export default function ProductInventoryPage({
  mode,
  initialData,
  storeIds,
  canViewCost,
}: Props) {
  const [data] = useState(initialData)
  const [query, setQuery] = useState('')
  const [activeTab, setActiveTab] = useState<'products' | 'suppliers' | 'history'>('products')
  const [modal, setModal] = useState(false)
  const [editing, setEditing] = useState<Product | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, startTransition] = useTransition()

  const [form, setForm] = useState<ProductForm>({
    storeId: storeIds[0] || '',
    name: '',
    category: '',
    brand: '',
    supplierId: '',
    branchId: data.branches[0]?.id || '',
  })

  const [variants, setVariants] = useState<VariantDraft[]>([
    emptyVariant(),
  ])

  const [stockEditor, setStockEditor] = useState<StockEditor | null>(null)
  const [targetQuantity, setTargetQuantity] = useState('0')
  const [openingUnitCost, setOpeningUnitCost] = useState('0')
  const [stockNote, setStockNote] = useState('')
  const [selectedSupplier, setSelectedSupplier] = useState('all')
  const [selectedBranch, setSelectedBranch] = useState('all')
  const [detailsProduct, setDetailsProduct] = useState<Product | null>(null)

  const getStock = (branchId: string, variantId: string) => {
    const row = data.branchStock.find(
      (item) =>
        item.branch_id === branchId &&
        item.product_variant_id === variantId
    )

    return Number(row?.quantity ?? 0)
  }

  const products = useMemo(() => {
    const search = query.trim().toLowerCase()

    return data.products.filter((product) => {
      const text = [
        product.name,
        product.category || '',
        product.brand || '',
        product.supplier?.name || '',
        ...product.dokkan_product_variants.map((variant) => [
          variant.sku,
          variant.barcode || '',
          variant.size || '',
          variant.color || '',
        ].join(' ')),
      ].join(' ').toLowerCase()

      return text.includes(search)
    })
  }, [data.products, query])

  const reload = () => window.location.reload()

  const getProductQuantity = (product: Product) =>
    product.dokkan_product_variants.reduce((total, variant) => {
      const branches = selectedBranch === 'all'
        ? data.branches.filter((branch) => branch.store_id === product.store_id)
        : data.branches.filter(
            (branch) =>
              branch.id === selectedBranch &&
              branch.store_id === product.store_id
          )

      return total + branches.reduce(
        (sum, branch) => sum + getStock(branch.id, variant.id),
        0
      )
    }, 0)

  const archiveProduct = (product: Product) => {
    const nextStatus = product.status === 'active' ? 'inactive' : 'active'
    const label = nextStatus === 'inactive' ? 'أرشفة' : 'استعادة'

    if (!window.confirm(
      'هل تريد ' + label + ' المنتج «' + product.name + '»؟'
    )) return

    setError('')
    setNotice('')

    startTransition(async () => {
      try {
        await saveProductWithVariantsAction({
          id: product.id,
          name: product.name,
          category: product.category || 'بدون تصنيف',
          brand: product.brand || '',
          status: nextStatus,
          variants: product.dokkan_product_variants.map((variant) => ({
            id: variant.id,
            sku: variant.sku,
            barcode: variant.barcode || '',
            size: variant.size || '',
            color: variant.color || '',
            price: Number(variant.price || 0),
            cost: Number(variant.cost || 0),
          })),
        })

        setNotice(
          nextStatus === 'inactive'
            ? 'تمت أرشفة المنتج مع الاحتفاظ بسجلاته.'
            : 'تمت استعادة المنتج.'
        )

        reload()
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : 'تعذر تحديث حالة المنتج.'
        )
      }
    })
  }

  const updateVariant = (
    index: number,
    patch: Partial<VariantDraft>
  ) => {
    setVariants((items) =>
      items.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...patch } : item
      )
    )
  }

  const openCreate = () => {
    setEditing(null)
    setForm({
      storeId: storeIds[0] || '',
      name: '',
      category: '',
      brand: '',
      supplierId: '',
      branchId: data.branches.find(
        (item) => item.status === 'active'
      )?.id || '',
    })
    setVariants([emptyVariant()])
    setError('')
    setNotice('')
    setModal(true)
  }

  const openEdit = (product: Product) => {
    setEditing(product)
    setForm({
      storeId: product.store_id,
      name: product.name,
      category: product.category || '',
      brand: product.brand || '',
      supplierId: product.supplier_id || '',
      branchId: data.branches.find(
        (branch) =>
          branch.store_id === product.store_id &&
          branch.status === 'active'
      )?.id || '',
    })

    setVariants(product.dokkan_product_variants.map((variant) => ({
      id: variant.id,
      sku: variant.sku,
      barcode: variant.barcode || '',
      size: variant.size || '',
      color: variant.color || '',
      price: Number(variant.price),
      cost: Number(variant.cost || 0),
    })))

    setError('')
    setNotice('')
    setModal(true)
    }

  const saveProduct = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setNotice('')

    startTransition(async () => {
      try {
        if (!form.name.trim()) {
          throw new Error('اكتب اسم المنتج.')
        }

        if (!form.category.trim()) {
          throw new Error('اكتب تصنيف المنتج.')
        }

        if (!form.supplierId) {
          throw new Error('اختر المورد الأساسي للمنتج.')
        }

        if (!variants.length) {
          throw new Error('أضف متغيرًا واحدًا على الأقل.')
        }

        if (editing) {
          await saveProductWithSupplierAndVariantsAction({
            id: editing.id,
            name: form.name,
            category: form.category,
            brand: form.brand,
            status: editing.status,
            supplierId: form.supplierId,
            branchId: form.branchId || undefined,
            variants,
          })
        } else {
          if (!form.branchId) {
            throw new Error('اختر الفرع الذي سيُسجل فيه المنتج.')
          }

          await createProductWithStockAction({
            storeId: form.storeId,
            branchId: form.branchId,
            supplierId: form.supplierId,
            name: form.name,
            category: form.category,
            brand: form.brand,
            variants: variants.map((variant) => ({
              ...variant,
              quantity: 0,
            })),
          })
        }

        setNotice('تم حفظ بيانات المنتج بنجاح.')
        setModal(false)
        reload()
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : 'حدث خطأ أثناء حفظ المنتج.'
        )
      }
    })
  }

  const openStockEditor = (
    product: Product,
    variant: Variant,
    branch: Branch
  ) => {
    const quantity = getStock(branch.id, variant.id)

    const hasOperationalMovements = data.movements.some(
      (movement) =>
        movement.product_variant_id === variant.id &&
        movement.movement_type !== 'opening'
    )

    const hasOpeningInThisBranch = data.movements.some(
      (movement) =>
        movement.product_variant_id === variant.id &&
        movement.branch_id === branch.id &&
        movement.movement_type === 'opening'
    )

    const isOpening =
      !hasOperationalMovements &&
      !hasOpeningInThisBranch

    setStockEditor({
      branchId: branch.id,
      variantId: variant.id,
      productName: product.name,
      variantName: variant.sku,
      currentQuantity: quantity,
      isOpening,
    })

    setTargetQuantity(isOpening ? '0' : String(quantity))
    setOpeningUnitCost('0')
    setStockNote('')
    setError('')
  }

  const saveStock = () => {
    if (!stockEditor) return

    const quantity = Number(targetQuantity)

    if (!Number.isFinite(quantity) || quantity < 0) {
      setError('أدخل كمية صحيحة لا تقل عن صفر.')
      return
    }

    if (stockEditor.isOpening && quantity <= 0) {
      setError('أدخل كمية افتتاحية أكبر من صفر.')
      return
    }

    const unitCost = Number(openingUnitCost)

    if (
      stockEditor.isOpening &&
      canViewCost &&
      (!Number.isFinite(unitCost) || unitCost < 0)
    ) {
      setError('أدخل تكلفة وحدة صحيحة لا تقل عن صفر.')
      return
    }

    setError('')
    setNotice('')

    startTransition(async () => {
      try {
        if (stockEditor.isOpening) {
          await recordOpeningStockWithCostAction({
            branchId: stockEditor.branchId,
            variantId: stockEditor.variantId,
            quantity,
            ...(canViewCost ? { unitCost } : {}),
            note: stockNote,
          })
        } else {
          await setVariantBranchStockAction({
            branchId: stockEditor.branchId,
            variantId: stockEditor.variantId,
            quantity,
            note: stockNote,
          })
        }

        setStockEditor(null)
        setNotice(
          stockEditor.isOpening
            ? canViewCost
              ? 'تم تسجيل الرصيد الافتتاحي وتحديث متوسط التكلفة.'
              : 'تم تسجيل الرصيد الافتتاحي بنجاح.'
            : 'تم تحديث رصيد الفرع كتسوية دون تغيير متوسط التكلفة.'
        )
        reload()
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : 'تعذر تحديث كمية المخزون.'
        )
      }
    })
    }

  const renderProductCard = (product: Product) => (
    <article
      key={product.id}
      className="rounded-2xl border border-[#e2e8f0] bg-white p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-extrabold text-[#172b3a]">
            {product.name}
          </h3>
          <p className="mt-1 text-sm text-[#64748b]">
            {product.category || 'بدون تصنيف'}
            {product.brand ? ` · ${product.brand}` : ''}
          </p>
          {activeTab === 'suppliers' && (
            <p className="mt-1 text-xs text-[#0d9488]">
              {canViewCost
                ? 'اربط الموردين وتكاليف التوريد لكل متغير من البطاقات بالأسفل.'
                : 'عرض الموردين المرتبطين بكل متغير.'}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-3 py-1 text-xs font-bold ${
            product.status === 'active'
              ? 'bg-[#e4f4ef] text-[#087f70]'
              : 'bg-[#ffebeb] text-[#c43e3e]'
          }`}>
            {product.status === 'active' ? 'نشط' : 'مؤرشف'}
          </span>

          <button
            type="button"
            onClick={() => openEdit(product)}
            className="flex items-center gap-1 rounded-lg bg-[#eaf7f5] px-3 py-2 text-xs font-bold text-[#087f70]"
          >
            <Edit3 size={15} />
            تعديل
          </button>

          <button
            type="button"
            onClick={() => printProductBarcodes(product)}
            className="flex items-center gap-1 rounded-lg bg-[#edf2ff] px-3 py-2 text-xs font-bold text-[#3156a5]"
          >
            <Printer size={15} />
            طباعة الباركود
          </button>
        </div>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {product.dokkan_product_variants.map((variant) => {
          const averageCost = Number(variant.cost || 0)
          const salePrice = Number(variant.price || 0)
          const profit = salePrice - averageCost

          return (
            <div
              key={variant.id}
              className="rounded-xl border border-[#edf0f3] bg-[#f8fafb] p-3"
            >
              <div className="flex flex-wrap justify-between gap-2 text-sm font-bold">
                <span>{variant.sku}</span>
                <span>{money(salePrice)}</span>
              </div>

              <p className="mt-1 text-xs text-[#64748b]">
                {variant.size || 'مقاس عام'} · {variant.color || 'لون عام'}
              </p>

              <p className="mt-1 text-xs text-[#64748b]">
                الباركود: {variant.barcode || 'غير متوفر'}
              </p>

              {canViewCost && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div className="rounded-lg bg-white p-2">
                    <p className="text-[11px] text-[#64748b]">
                      متوسط تكلفة الوحدة
                    </p>
                    <p className="mt-1 text-sm font-extrabold text-[#172b3a]">
                      {money(averageCost)}
                    </p>
                  </div>

                  <div className="rounded-lg bg-white p-2">
                    <p className="text-[11px] text-[#64748b]">
                      هامش الربح للوحدة
                    </p>
                    <p className={`mt-1 text-sm font-extrabold ${
                      profit >= 0 ? 'text-[#087f70]' : 'text-[#c43e3e]'
                    }`}>
                      {money(profit)}
                    </p>
                  </div>
                </div>
              )}

              {activeTab === 'suppliers' && (
                <div className="mt-3">
                  <VariantSupplierManager
                    variantId={variant.id}
                    suppliers={data.suppliers}
                    canViewCost={canViewCost}
                  />
                </div>
              )}

              {mode === 'inventory' && activeTab === 'products' && (
                <div className="mt-3 space-y-2">
                  {data.branches
                    .filter((branch) => branch.store_id === product.store_id)
                    .map((branch) => {
                      const quantity = getStock(branch.id, variant.id)

                      return (
                        <div
                          key={branch.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white p-3"
                        >
                          <div>
                            <p className="text-xs font-bold">{branch.name}</p>
                            <p className={`mt-1 text-sm font-extrabold ${
                              quantity <= 0
                                ? 'text-[#64748b]'
                                : 'text-[#087f70]'
                            }`}>
                              {quantity.toLocaleString('ar-EG')} قطعة
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => openStockEditor(product, variant, branch)}
                            className="rounded-lg bg-[#0d9488] px-3 py-2 text-xs font-bold text-white"
                          >
                            {quantity <= 0 ? 'تسجيل الرصيد' : 'تعديل الكمية'}
                          </button>
                        </div>
                      )
                    })}
                </div>
              )}

              {mode === 'products' && activeTab === 'products' && variant.barcode && (
                <button
                  type="button"
                  onClick={() => printProductBarcodes({
                    ...product,
                    dokkan_product_variants: [variant],
                  })}
                  className="mt-3 flex items-center gap-2 rounded-lg bg-[#edf2ff] px-3 py-2 text-xs font-bold text-[#3156a5]"
                >
                  <Printer size={14} />
                  طباعة باركود المتغير
                </button>
              )}
            </div>
          )
        })}
      </div>
    </article>
  )      {activeTab === 'history' && (
        <div className="overflow-x-auto rounded-2xl border border-[#e2e8f0] bg-white">
          <table className="w-full min-w-[650px] text-right text-sm">
            <thead className="bg-[#f3f7f7] text-[#475569]">
              <tr>
                <th className="p-3">التاريخ</th>
                <th className="p-3">المنتج</th>
                <th className="p-3">الفرع</th>
                <th className="p-3">نوع الحركة</th>
                <th className="p-3">الكمية</th>
              </tr>
            </thead>
            <tbody>
              {[...data.movements]
                .sort((a, b) =>
                  new Date(b.created_at || 0).getTime() -
                  new Date(a.created_at || 0).getTime()
                )
                .map((movement, index) => {
                  const product = data.products.find((item) =>
                    item.dokkan_product_variants.some(
                      (variant) => variant.id === movement.product_variant_id
                    )
                  )

                  const branch = data.branches.find(
                    (item) => item.id === movement.branch_id
                  )

                  return (
                    <tr
                      key={movement.id || `${movement.branch_id}-${movement.product_variant_id}-${index}`}
                      className="border-t border-[#edf0f3]"
                    >
                      <td className="p-3">
                        {movement.created_at
                          ? new Date(movement.created_at).toLocaleString('ar-EG')
                          : '—'}
                      </td>
                      <td className="p-3">{product?.name || 'منتج غير معروف'}</td>
                      <td className="p-3">{branch?.name || '—'}</td>
                      <td className="p-3">
                        {movementLabels[movement.movement_type] || movement.movement_type}
                      </td>
                      <td className="p-3 font-bold">
                        {Number(movement.quantity).toLocaleString('ar-EG')}
                      </td>
                    </tr>
                  )
                })}
            </tbody>
          </table>

          {!data.movements.length && (
            <p className="p-8 text-center text-sm text-[#64748b]">
              لا توجد حركات مخزون مسجلة.
            </p>
          )}
        </div>
      )}

      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3">
          <form
            onSubmit={saveProduct}
            className="max-h-[92vh] w-full max-w-4xl space-y-5 overflow-y-auto rounded-2xl bg-white p-4 sm:p-6"
          >
            <div>
              <h3 className="text-xl font-extrabold text-[#172b3a]">
                {editing ? 'تعديل بيانات المنتج' : 'إضافة منتج جديد'}
              </h3>
              <p className="mt-1 text-sm text-[#64748b]">
                {editing
                  ? 'عدّل بيانات المنتج ومتغيراته وأسعار البيع. متوسط التكلفة لا يتم تعديله يدويًا.'
                  : 'أدخل تعريف المنتج ومتغيراته وأسعار البيع. يبدأ متوسط التكلفة بصفر ويتحدد عند تسجيل الرصيد الافتتاحي أو استلام المشتريات.'}
              </p>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <Field
                label="اسم المنتج"
                required
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />

              <Field
                label="التصنيف"
                required
                value={form.category}
                onChange={(event) => setForm({ ...form, category: event.target.value })}
                placeholder="مثال: ملابس، أجهزة، مواد غذائية..."
              />

              <Field
                label="العلامة التجارية"
                value={form.brand}
                onChange={(event) => setForm({ ...form, brand: event.target.value })}
              />

              <SelectField
                label="المورد الأساسي"
                value={form.supplierId}
                onChange={(value) => setForm({ ...form, supplierId: value })}
                required
              >
                <option value="">اختر المورد</option>
                {data.suppliers
                  .filter((supplier) =>
                    supplier.store_id === form.storeId &&
                    supplier.status === 'active'
                  )
                  .map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>
                      {supplier.name}
                    </option>
                  ))}
              </SelectField>
            </div>

            {editing && variants.some((variant) => !variant.id) && (
              <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafb] p-3">
                <SelectField
                  label="الفرع الذي سيُنشأ فيه المتغير الجديد برصيد صفر"
                  value={form.branchId}
                  onChange={(value) => setForm({ ...form, branchId: value })}
                  required
                >
                  <option value="">اختر الفرع</option>
                  {data.branches
                    .filter((branch) =>
                      branch.store_id === form.storeId && branch.status === 'active'
                    )
                    .map((branch) => (
                      <option key={branch.id} value={branch.id}>
                        {branch.name}
                      </option>
                    ))}
                </SelectField>
                <p className="mt-2 text-xs leading-5 text-[#64748b]">
                  هذا الاختيار مطلوب فقط لإنشاء سجل المتغير الجديد في الفرع دون إضافة أي كمية.
                </p>
              </div>
            )}

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-extrabold">متغيرات المنتج</h4>
                  <p className="mt-1 text-xs text-[#64748b]">
                    كل مقاس أو لون أو تركيبة لها SKU وباركود وسعر بيع مستقل. متوسط التكلفة يُحسب تلقائيًا.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setVariants((items) => [...items, emptyVariant()])}
                  className="flex items-center gap-1 rounded-lg bg-[#eaf7f5] px-3 py-2 text-xs font-bold text-[#087f70]"
                >
                  <Plus size={15} />
                  إضافة متغير
                </button>
              </div>              {variants.map((variant, index) => (
                <div
                  key={variant.id || index}
                  className="grid gap-3 rounded-xl border border-[#e2e8f0] p-3 md:grid-cols-3"
                >
                  <Field
                    label="SKU"
                    value={variant.sku}
                    placeholder="يُنشأ تلقائيًا عند تركه فارغًا"
                    onChange={(event) => updateVariant(index, { sku: event.target.value })}
                  />

                  <Field
                    label="الباركود"
                    value={variant.barcode}
                    placeholder="يُنشأ تلقائيًا عند تركه فارغًا"
                    onChange={(event) => updateVariant(index, { barcode: event.target.value })}
                  />

                  <Field
                    label="المقاس / النوع"
                    value={variant.size}
                    onChange={(event) => updateVariant(index, { size: event.target.value })}
                  />

                  <Field
                    label="اللون / الوصف"
                    value={variant.color}
                    onChange={(event) => updateVariant(index, { color: event.target.value })}
                  />

                  <Field
                    label="سعر البيع بالجنيه"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={variant.price}
                    onChange={(event) => updateVariant(index, { price: Number(event.target.value) })}
                  />

                  {canViewCost && (
                    <div className="rounded-xl bg-[#f1f5f9] p-3">
                      <p className="text-xs font-semibold text-[#64748b]">
                        متوسط التكلفة الحالي
                      </p>
                      <p className="mt-2 text-sm font-extrabold text-[#172b3a]">
                        {variant.id ? money(variant.cost) : money(0)}
                      </p>
                      <p className="mt-1 text-[11px] text-[#64748b]">
                        للقراءة فقط — يتغير من الرصيد الافتتاحي والمشتريات المستلمة.
                      </p>
                    </div>
                  )}

                  {variants.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setVariants((items) => items.filter((_, itemIndex) => itemIndex !== index))}
                      className="flex items-center gap-2 text-sm font-bold text-[#c43e3e]"
                    >
                      <Trash2 size={16} />
                      إزالة من النموذج
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="rounded-xl bg-[#edf4f4] p-3 text-xs leading-6 text-[#475569]">
              <strong>ملاحظة مهمة:</strong> حفظ المنتج لا ينشئ فاتورة شراء ولا يضيف كمية للمخزون. يتم تحديد المورد الفعلي وتكلفة التوريد والكمية عند إنشاء فاتورة المشتريات واستلامها. ربط المورد يتم لكل متغير من تبويب الموردين. لا يمكن تعديل متوسط التكلفة يدويًا.
            </div>

            <div className="flex flex-wrap justify-end gap-3">
              <button
                type="button"
                onClick={() => setModal(false)}
                className="rounded-xl border border-[#e2e8f0] px-4 py-2.5 font-bold"
              >
                إلغاء
              </button>

              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-[#0d9488] px-5 py-2.5 font-bold text-white disabled:opacity-50"
              >
                {busy ? 'جارٍ الحفظ...' : 'حفظ المنتج'}
              </button>
            </div>
          </form>
        </div>
      )}

      {stockEditor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3">
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5">
            <div>
              <h3 className="text-xl font-extrabold text-[#172b3a]">
                {stockEditor.isOpening
                  ? 'تسجيل الرصيد الافتتاحي'
                  : 'تسوية المخزون'}
              </h3>
              <p className="mt-1 text-sm text-[#64748b]">
                {stockEditor.productName} · {stockEditor.variantName}
              </p>
              <p className="mt-1 text-xs text-[#64748b]">
                الرصيد الحالي: {stockEditor.currentQuantity}
              </p>
            </div>

            {stockEditor.isOpening ? (
              <>
                <p className="rounded-lg bg-[#eaf7f5] p-3 text-xs leading-6 text-[#087f70]">
                  لم تظهر حركات تشغيلية لهذا المتغير في هذا الفرع. سجّل الكمية الموجودة فعليًا. سيُحسب متوسط التكلفة داخل قاعدة البيانات وفق صلاحيتك.
                </p>

                <Field
                  label="كمية الرصيد الافتتاحي"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={targetQuantity}
                  onChange={(event) => setTargetQuantity(event.target.value)}
                />

                {canViewCost && (
                  <Field
                    label="تكلفة الوحدة بالجنيه"
                    type="number"
                    min="0"
                    step="0.01"
                    value={openingUnitCost}
                    onChange={(event) => setOpeningUnitCost(event.target.value)}
                  />
                )}
              </>
            ) : (
              <>
                <p className="rounded-lg bg-[#fff8e8] p-3 text-xs leading-6 text-[#946200]">
                  هذا المتغير لديه حركات سابقة. التعديل هنا تسوية للكمية فقط، ولن يغيّر متوسط التكلفة.
                </p>

                <Field
                  label="الكمية النهائية بعد التسوية"
                  type="number"
                  min="0"
                  step="0.01"
                  value={targetQuantity}
                  onChange={(event) => setTargetQuantity(event.target.value)}
                />
              </>
            )}

            <Field
              label="ملاحظة (اختياري)"
              value={stockNote}
              onChange={(event) => setStockNote(event.target.value)}
              placeholder="سبب التسجيل أو التسوية"
            />

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setStockEditor(null)}
                className="rounded-xl border border-[#e2e8f0] px-4 py-2.5 font-bold"
              >
                إلغاء
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={saveStock}
                className="rounded-xl bg-[#0d9488] px-5 py-2.5 font-bold text-white disabled:opacity-50"
              >
                {busy
                  ? 'جارٍ الحفظ...'
                  : stockEditor.isOpening
                    ? 'تسجيل الرصيد الافتتاحي'
                    : 'حفظ التسوية'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}