
'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  Barcode,
  CheckCircle2,
  FileText,
  Minus,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react'

import {
  createPosSale,
  getPosInvoiceByNumber,
} from '@/app/actions/pos'
import { calculateSaleTotals, paymentMethods } from '@/lib/pos'
import type { PaymentMethod, SaleItem } from '@/data/models'

type PosVariant = {
  id: string
  sku: string | null
  barcode: string | null
  size: string | null
  color: string | null
  price: number | string
}

type PosProduct = {
  id: string
  name: string
  category: string | null
  status: string
  dokkan_product_variants: PosVariant[]
}

type PosBranch = {
  id: string
  name: string
  status: string
}

type PosMovement = {
  branch_id: string
  product_variant_id: string
  movement_type: string
  quantity: number | string
}

type PosCustomer = {
  id: string
  name: string
  phone: string | null
  status: string
}

type PosCatalog = {
  products: PosProduct[]
  branches: PosBranch[]
  movements: PosMovement[]
  customers: PosCustomer[]
}

type PosPageProps = {
  initialData: PosCatalog
  taxEnabled: boolean
  taxRate: number
}

type PosInvoiceResult = {
  id: string
  invoiceNumber: string
  createdAt: string
  total: number
  amountPaid: number
  remaining: number
  status: string
  paymentMethod: string
  customerName: string
  branchName: string
  items: Array<{
    name: string
    sku: string | null
    barcode: string | null
    quantity: number
    unitPrice: number
    discount: number
  }>
}

const money = (value: number) =>
  `${Number(value || 0).toLocaleString('ar-EG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ج.م`

export default function PosPage({
  initialData,
  taxEnabled,
  taxRate,
}: PosPageProps) {
  const router = useRouter()

  // يحتفظ المفتاح ببصمة بيانات الفاتورة حتى لا يتغير عند إعادة
  // المحاولة بنفس البيانات، ويتغير تلقائيًا عند تعديل الفاتورة.
  const requestKey = useRef<{
    fingerprint: string
    key: string
  } | null>(null)

  const scannerInputRef = useRef<HTMLInputElement>(null)

  const [query, setQuery] = useState('')
  const [scanMode, setScanMode] = useState(false)
  const [scanValue, setScanValue] = useState('')
  const [invoiceQuery, setInvoiceQuery] = useState('')
  const [invoiceResult, setInvoiceResult] =
    useState<PosInvoiceResult | null>(null)
  const [invoiceLoading, setInvoiceLoading] = useState(false)
  const [invoiceError, setInvoiceError] = useState<string | null>(null)

  const [branchId, setBranchId] = useState(
    initialData.branches.find((branch) => branch.status === 'active')?.id ?? ''
  )
  const [cart, setCart] = useState<SaleItem[]>([])
  const [discount, setDiscount] = useState(0)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
  const [customerId, setCustomerId] = useState('')
  const [notes, setNotes] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (scanMode) {
      scannerInputRef.current?.focus()
    }
  }, [scanMode])

  const branches = initialData.branches.filter(
    (branch) => branch.status === 'active'
  )

  const products = initialData.products.filter(
    (product) => product.status === 'active'
  )

  const customers = initialData.customers.filter(
    (customer) => customer.status === 'active'
  )

  const stockMap = useMemo(() => {
    const result = new Map<string, number>()

    for (const movement of initialData.movements) {
      const key = `${movement.branch_id}:${movement.product_variant_id}`

      const positiveTypes = [
        'opening',
        'purchase',
        'return',
        'adjustment',
        'transfer_in',
      ]

      const negativeTypes = ['sale', 'transfer_out', 'damage']

      const sign = positiveTypes.includes(movement.movement_type)
        ? 1
        : negativeTypes.includes(movement.movement_type)
          ? -1
          : 0

      result.set(
        key,
        (result.get(key) ?? 0) + sign * Number(movement.quantity)
      )
    }

    return result
  }, [initialData.movements])

  const getStock = (variantId: string) =>
    Math.max(0, stockMap.get(`${branchId}:${variantId}`) ?? 0)

  const results = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()

    return products.flatMap((product) =>
      product.dokkan_product_variants
        .map((variant) => ({ product, variant }))
        .filter(({ product, variant }) => {
          if (!normalizedQuery) return true

          const searchable = [
            product.name,
            product.category ?? '',
            variant.sku ?? '',
            variant.barcode ?? '',
            variant.size ?? '',
            variant.color ?? '',
          ]
            .join(' ')
            .toLowerCase()

          return searchable.includes(normalizedQuery)
        })
    )
  }, [products, query])

  // توحيد المجموع الفرعي مع دقة قاعدة البيانات: منزلتان عشريتان.
  const totals = calculateSaleTotals(cart, discount)

  const subtotalAmount =
    Math.round((totals.subtotal + Number.EPSILON) * 100) / 100

  // حساب الخصم بعد تقريب المجموع الفرعي.
  const discountAmount =
    Math.round(
      (subtotalAmount * (discount / 100) + Number.EPSILON) * 100
    ) / 100

  const taxableAmount = Math.max(0, subtotalAmount - discountAmount)

  const effectiveTaxRate = Number.isFinite(taxRate) ? taxRate : 0

  // حساب الضريبة بعد الخصم، مع التقريب لمنزلتين.
  const taxAmount = taxEnabled
    ? Math.round(
        (taxableAmount * (effectiveTaxRate / 100) + Number.EPSILON) * 100
      ) / 100
    : 0

  const saleTotal =
    Math.round((taxableAmount + taxAmount + Number.EPSILON) * 100) / 100

  const addProduct = (product: PosProduct, variant: PosVariant) => {
    const stock = getStock(variant.id)

    if (stock <= 0) {
      setError('هذا الصنف غير متوفر في الفرع المحدد')
      return
    }

    setError(null)
    setMessage(null)

    const name = [
      product.name,
      variant.size ? `مقاس ${variant.size}` : '',
      variant.color ?? '',
    ]
      .filter(Boolean)
      .join(' - ')

    setCart((current) => {
      const existing = current.find(
        (item) => item.productVariantId === variant.id
      )

      if (existing) {
        return current.map((item) =>
          item.productVariantId === variant.id
            ? { ...item, quantity: Math.min(item.quantity + 1, stock) }
            : item
        )
      }

      return [
        ...current,
        {
          productVariantId: variant.id,
          name,
          quantity: 1,
          unitPrice: Number(variant.price),
          discount: 0,
        },
      ]
    })
  }

  const handleScannerSubmit = () => {
    const barcode = scanValue.trim()

    if (!barcode) {
      setError('امسح الباركود أولاً')
      return
    }

    const match = products
      .flatMap((product) =>
        product.dokkan_product_variants.map((variant) => ({
          product,
          variant,
        }))
      )
      .find(({ variant }) => variant.barcode?.trim() === barcode)

    if (!match) {
      setError(`لم يتم العثور على منتج بالباركود: ${barcode}`)
      setScanValue('')
      scannerInputRef.current?.focus()
      return
    }

    addProduct(match.product, match.variant)
    setScanValue('')
    setScanMode(true)

    window.setTimeout(() => {
      scannerInputRef.current?.focus()
    }, 50)
  }

  const searchPreviousInvoice = async () => {
    const value = invoiceQuery.trim().toUpperCase()

    if (!value) {
      setInvoiceError('اكتب رقم الفاتورة للبحث')
      setInvoiceResult(null)
      return
    }

    setInvoiceLoading(true)
    setInvoiceError(null)
    setInvoiceResult(null)

    try {
      const result = await getPosInvoiceByNumber(value)

      if (!result.ok) {
        setInvoiceError(result.message)
        return
      }

      setInvoiceResult(result.invoice)
    } catch (searchError) {
      console.error('[POS] Invoice lookup failed:', searchError)
      setInvoiceError('تعذر البحث عن الفاتورة حاليًا')
    } finally {
      setInvoiceLoading(false)
    }
  }

  const updateQuantity = (
    variantId: string,
    nextQuantity: number
  ) => {
    const stock = getStock(variantId)

    if (nextQuantity <= 0) {
      setCart((current) =>
        current.filter((item) => item.productVariantId !== variantId)
      )
      return
    }

    if (nextQuantity > stock) {
      setError('الكمية المطلوبة أكبر من المخزون المتاح')
      return
    }

    setError(null)

    setCart((current) =>
      current.map((item) =>
        item.productVariantId === variantId
          ? { ...item, quantity: nextQuantity }
          : item
      )
    )
  }

  const removeProduct = (variantId: string) => {
    setCart((current) =>
      current.filter((item) => item.productVariantId !== variantId)
    )
  }

  const confirmSale = async () => {
    if (submitting) return

    if (!branchId) {
      setError('اختر الفرع أولاً')
      return
    }

    if (cart.length === 0) {
      setError('أضف منتجات إلى الفاتورة أولاً')
      return
    }

    const invalidItem = cart.find((item) => {
      const stock = getStock(item.productVariantId)
      return item.quantity <= 0 || item.quantity > stock
    })

    if (invalidItem) {
      setError('راجع كميات المنتجات قبل تأكيد البيع')
      return
    }

    const amountPaid = saleTotal

    // البصمة تشمل جميع البيانات المؤثرة في الفاتورة.
    // إعادة المحاولة بنفس البيانات تستخدم المفتاح نفسه.
    // تعديل أي بيانات ينتج مفتاحًا جديدًا تلقائيًا.
    const salePayload = {
      branchId,
      items: cart.map((item) => ({
        variantId: item.productVariantId,
        quantity: item.quantity,
      })),
      discountPercent: discount,
      paymentMethod,
      customerId: customerId || null,
      notes,
    }

    const fingerprint = JSON.stringify(salePayload)

    if (
      !requestKey.current ||
      requestKey.current.fingerprint !== fingerprint
    ) {
      requestKey.current = {
        fingerprint,
        key: crypto.randomUUID(),
      }
    }

    const idempotencyKey = requestKey.current.key

    setSubmitting(true)
    setError(null)
    setMessage(null)

    try {
      const result = await createPosSale({
        ...salePayload,
        amountPaid,
        idempotencyKey,
      })

      if (!result.ok) {
        setError(result.message)
        return
      }

      setMessage(`تم تسجيل الفاتورة بنجاح: ${result.saleId}`)
      setCart([])
      setDiscount(0)
      setCustomerId('')
      setNotes('')
      requestKey.current = null
      router.refresh()
    } catch (saleError) {
      console.error('[POS] Confirm sale failed:', saleError)
      setError('حدث خطأ أثناء حفظ الفاتورة. حاول مرة أخرى')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main
      dir="rtl"
      className="mx-auto w-full max-w-7xl min-w-0 space-y-5 p-4 sm:p-6"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[var(--foreground)]">
            نقطة البيع
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            ابحث عن المنتجات أو امسح الباركود لإضافتها إلى الفاتورة.
          </p>
        </div>

        <div className="rounded-xl bg-[var(--brand-soft)] px-4 py-2 text-sm font-bold text-[var(--brand)]">
          {cart.length.toLocaleString('ar-EG')} أصناف في السلة
        </div>
      </header>

      {error && (
        <div className="dokkan-status-danger rounded-xl p-3 text-sm font-semibold">
          {error}
        </div>
      )}

      {message && (
        <div className="dokkan-status-success rounded-xl p-3 text-sm font-semibold">
          {message}
        </div>
      )}

      <section className="dokkan-panel space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-extrabold text-[var(--foreground)]">
              البحث عن المنتجات
            </h2>
            <p className="mt-1 text-xs text-[var(--muted)]">
              الاسم، التصنيف، رقم الموديل، SKU أو الباركود.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setScanMode((current) => !current)
              setScanValue('')
              setError(null)
            }}
            className="dokkan-primary inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-bold"
          >
            <Barcode size={18} />
            {scanMode ? 'إيقاف وضع السكانر' : 'تشغيل السكانر'}
          </button>
        </div>

        {scanMode && (
          <div className="rounded-xl border border-[var(--brand)] bg-[var(--brand-soft)] p-3">
            <label className="mb-2 block text-sm font-bold text-[var(--foreground)]">
              امسح الباركود بالجهاز الخارجي
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                ref={scannerInputRef}
                value={scanValue}
                onChange={(event) => setScanValue(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    handleScannerSubmit()
                  }
                }}
                placeholder="ضع المؤشر هنا وامسح الباركود..."
                className="dokkan-input min-w-0 flex-1 rounded-xl px-3 py-3 text-sm"
                autoComplete="off"
                inputMode="none"
              />
              <button
                type="button"
                onClick={handleScannerSubmit}
                className="dokkan-primary rounded-xl px-5 py-3 text-sm font-bold"
              >
                إضافة المنتج
              </button>
            </div>
            <p className="mt-2 text-xs text-[var(--muted)]">
              يدعم أجهزة السكانر التي تعمل كلوحة مفاتيح USB أو Bluetooth وترسل
              زر Enter بعد قراءة الباركود.
            </p>
          </div>
        )}

        <div className="relative">
          <Search
            size={19}
            className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"
          />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="ابحث بالاسم أو رقم الموديل أو SKU أو الباركود..."
            className="dokkan-input w-full rounded-xl py-3 pr-10 pl-4 text-sm"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-bold text-[var(--foreground)]">
            الفرع
            <select
              value={branchId}
              onChange={(event) => setBranchId(event.target.value)}
              className="dokkan-input mt-2 w-full rounded-xl px-3 py-3"
            >
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {results.map(({ product, variant }) => {
            const stock = getStock(variant.id)

            return (
              <article
                key={variant.id}
                className="dokkan-card min-w-0 space-y-3 p-4"
              >
                <div>
                  <h3 className="font-extrabold text-[var(--foreground)]">
                    {product.name}
                  </h3>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    {[variant.size, variant.color, variant.sku]
                      .filter(Boolean)
                      .join(' · ') || 'بدون تفاصيل إضافية'}
                  </p>
                  {variant.barcode && (
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      الباركود: {variant.barcode}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <strong className="text-[var(--brand)]">
                    {money(Number(variant.price))}
                  </strong>
                  <span className="text-xs text-[var(--muted)]">
                    المتاح: {stock.toLocaleString('ar-EG')}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={stock <= 0}
                  onClick={() => addProduct(product, variant)}
                  className="dokkan-primary w-full rounded-xl px-3 py-2.5 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus size={16} className="ml-1 inline" />
                  إضافة للسلة
                </button>
              </article>
            )
          })}

          {results.length === 0 && (
            <p className="col-span-full rounded-xl bg-[var(--surface-secondary)] p-5 text-center text-sm text-[var(--muted)]">
              لا توجد منتجات مطابقة لبحثك.
            </p>
          )}
        </div>
      </section>

      <section className="dokkan-panel space-y-4 p-4 sm:p-5">
        <div>
          <h2 className="font-extrabold text-[var(--foreground)]">
            البحث عن فاتورة بيع سابقة
          </h2>
          <p className="mt-1 text-xs text-[var(--muted)]">
            أدخل رقم الفاتورة لمراجعة تفاصيل عملية بيع سابقة دون التأثير على السلة الحالية.
          </p>
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault()
            void searchPreviousInvoice()
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <input
            value={invoiceQuery}
            onChange={(event) => setInvoiceQuery(event.target.value)}
            placeholder="مثال: INV-12345678"
            className="dokkan-input min-w-0 flex-1 rounded-xl px-3 py-3 text-sm"
          />
          <button
            type="submit"
            disabled={invoiceLoading}
            className="dokkan-primary rounded-xl px-5 py-3 text-sm font-bold disabled:opacity-50"
          >
            {invoiceLoading ? 'جارٍ البحث...' : 'بحث عن الفاتورة'}
          </button>
        </form>

        {invoiceError && (
          <p className="dokkan-status-danger rounded-xl p-3 text-sm">
            {invoiceError}
          </p>
        )}

        {invoiceResult && (
          <div className="dokkan-card space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs text-[var(--muted)]">رقم الفاتورة</p>
                <h3 className="font-extrabold text-[var(--brand)]">
                  {invoiceResult.invoiceNumber}
                </h3>
              </div>
              <span className="text-xs text-[var(--muted)]">
                {new Date(invoiceResult.createdAt).toLocaleString('ar-EG')}
              </span>
            </div>

            <div className="grid gap-3 text-sm sm:grid-cols-2">
              <p>
                <span className="text-[var(--muted)]">العميل: </span>
                <strong>{invoiceResult.customerName}</strong>
              </p>
              <p>
                <span className="text-[var(--muted)]">الفرع: </span>
                <strong>{invoiceResult.branchName}</strong>
              </p>
              <p>
                <span className="text-[var(--muted)]">طريقة الدفع: </span>
                <strong>{invoiceResult.paymentMethod}</strong>
              </p>
              <p>
                <span className="text-[var(--muted)]">الحالة: </span>
                <strong>{invoiceResult.status}</strong>
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[440px] text-right text-sm">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[var(--muted)]">
                    <th className="p-2">الصنف</th>
                    <th className="p-2">الكمية</th>
                    <th className="p-2">السعر</th>
                    <th className="p-2">الخصم</th>
                  </tr>
                </thead>
                <tbody>
                  {invoiceResult.items.map((item, index) => (
                    <tr key={`${item.name}-${index}`} className="border-b border-[var(--line)]">
                      <td className="p-2">
                        <div className="font-semibold">{item.name}</div>
                        <div className="text-xs text-[var(--muted)]">
                          {item.sku || item.barcode || ''}
                        </div>
                      </td>
                      <td className="p-2">
                        {item.quantity.toLocaleString('ar-EG')}
                      </td>
                      <td className="p-2 whitespace-nowrap">
                        {money(item.unitPrice)}
                      </td>
                      <td className="p-2 whitespace-nowrap">
                        {money(item.discount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid gap-2 rounded-xl bg-[var(--surface-secondary)] p-3 text-sm sm:grid-cols-3">
              <p>
                الإجمالي:
                <strong className="mr-1">{money(invoiceResult.total)}</strong>
              </p>
              <p>
                المدفوع:
                <strong className="mr-1">{money(invoiceResult.amountPaid)}</strong>
              </p>
              <p>
                المتبقي:
                <strong className="mr-1">{money(invoiceResult.remaining)}</strong>
              </p>
            </div>
          </div>
        )}
      </section>

      <section className="dokkan-panel space-y-4 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-extrabold text-[var(--foreground)]">
            سلة البيع الحالية
          </h2>
          <span className="text-sm text-[var(--muted)]">
            {cart.length.toLocaleString('ar-EG')} أصناف
          </span>
        </div>

        {cart.length === 0 ? (
          <div className="rounded-xl bg-[var(--surface-secondary)] p-8 text-center">
            <ShoppingCart
              size={30}
              className="mx-auto text-[var(--muted)]"
            />
            <p className="mt-3 text-sm text-[var(--muted)]">
              السلة فارغة. أضف المنتجات لإتمام عملية البيع.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {cart.map((item) => {
              const stock = getStock(item.productVariantId)

              return (
                <div
                  key={item.productVariantId}
                  className="dokkan-card flex flex-wrap items-center justify-between gap-3 p-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="break-words font-bold text-[var(--foreground)]">
                      {item.name}
                    </p>
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      {money(item.unitPrice)} · المتاح {stock}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateQuantity(
                          item.productVariantId,
                          item.quantity - 1
                        )
                      }
                      className="rounded-lg border border-[var(--line)] p-2"
                      aria-label="تقليل الكمية"
                    >
                      <Minus size={16} />
                    </button>

                    <span className="min-w-7 text-center font-bold">
                      {item.quantity.toLocaleString('ar-EG')}
                    </span>

                    <button
                      type="button"
                      onClick={() =>
                        updateQuantity(
                          item.productVariantId,
                          item.quantity + 1
                        )
                      }
                      disabled={item.quantity >= stock}
                      className="rounded-lg border border-[var(--line)] p-2 disabled:opacity-40"
                      aria-label="زيادة الكمية"
                    >
                      <Plus size={16} />
                    </button>

                    <button
                      type="button"
                      onClick={() => removeProduct(item.productVariantId)}
                      className="rounded-lg p-2 text-red-600 hover:bg-red-50"
                      aria-label="حذف المنتج من السلة"
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>

                  <p className="w-full text-left text-sm font-extrabold text-[var(--brand)] sm:w-auto">
                    {money(item.unitPrice * item.quantity)}
                  </p>
                </div>
              )
            })}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-bold text-[var(--foreground)]">
            العميل
            <select
              value={customerId}
              onChange={(event) => setCustomerId(event.target.value)}
              className="dokkan-input mt-2 w-full rounded-xl px-3 py-3"
            >
              <option value="">عميل نقدي</option>
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                  {customer.phone ? ` - ${customer.phone}` : ''}
                </option>
              ))}
            </select>
          </label>

          <label className="text-sm font-bold text-[var(--foreground)]">
            طريقة الدفع
            <select
              value={paymentMethod}
              onChange={(event) =>
                setPaymentMethod(event.target.value as PaymentMethod)
              }
              className="dokkan-input mt-2 w-full rounded-xl px-3 py-3"
            >
              {paymentMethods.map((method) => (
                <option key={method.value} value={method.value}>
                  {method.label}
                </option>
              ))}
            </select>
          </label>

          <label className="text-sm font-bold text-[var(--foreground)]">
            الخصم (%)
            <input
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={discount}
              onChange={(event) => {
                const value = Number(event.target.value)
                setDiscount(
                  Number.isFinite(value)
                    ? Math.min(100, Math.max(0, value))
                    : 0
                )
              }}
              className="dokkan-input mt-2 w-full rounded-xl px-3 py-3"
            />
          </label>

          <label className="text-sm font-bold text-[var(--foreground)]">
            ملاحظات الفاتورة
            <input
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="ملاحظات اختيارية..."
              className="dokkan-input mt-2 w-full rounded-xl px-3 py-3"
            />
          </label>
        </div>

        <div className="space-y-3 rounded-xl bg-[var(--surface-secondary)] p-4">
          <div className="flex justify-between gap-3 text-sm">
            <span className="text-[var(--muted)]">المجموع الفرعي</span>
            <strong>{money(subtotalAmount)}</strong>
          </div>
          <div className="flex justify-between gap-3 text-sm">
            <span className="text-[var(--muted)]">الخصم</span>
            <strong>{money(discountAmount)}</strong>
          </div>
          {taxEnabled && (
            <div className="flex justify-between gap-3 text-sm">
              <span className="text-[var(--muted)]">
                الضريبة ({effectiveTaxRate}%)
              </span>
              <strong>{money(taxAmount)}</strong>
            </div>
          )}
          <div className="flex justify-between gap-3 border-t border-[var(--line)] pt-3 text-lg">
            <span className="font-extrabold">الإجمالي النهائي</span>
            <strong className="text-[var(--brand)]">
              {money(saleTotal)}
            </strong>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void confirmSale()}
          disabled={submitting || cart.length === 0 || !branchId}
          className="dokkan-primary flex w-full items-center justify-center gap-2 rounded-xl px-5 py-4 font-extrabold disabled:cursor-not-allowed disabled:opacity-50"
        >
          <CheckCircle2 size={19} />
          {submitting ? 'جارٍ تسجيل البيع...' : 'تأكيد البيع وحفظ الفاتورة'}
        </button>
      </section>
    </main>
  )
}
