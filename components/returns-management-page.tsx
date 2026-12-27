'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  createSaleExchange,
  createSaleReturn,
} from '@/app/actions/returns'
import {
  RotateCcw, Search, Package, CheckCircle2, AlertCircle, Loader2,
  Printer, ArrowLeftRight,
} from 'lucide-react'

type PaymentMethod = 'cash' | 'card' | 'transfer'
type ItemCondition = 'sellable' | 'damaged'
type OperationType = 'return' | 'exchange'

type VariantInfo = {
  sku?: string | null
  size?: string | null
  color?: string | null
  dokkan_products?: { name?: string | null } | null
}

type SaleItem = {
  id: string
  product_variant_id: string
  quantity: number
  unit_price: number
  discount: number
  dokkan_product_variants?: VariantInfo | null
}

type Sale = {
  id: string
  store_id?: string
  branch_id: string
  total: number
  amount_paid: number
  remaining: number
  payment_method: string
  status: string
  created_at: string
  dokkan_branches?: { name?: string | null } | null
  dokkan_customers?: { name?: string | null; phone?: string | null } | null
  dokkan_sale_items: SaleItem[]
}

type ReturnItem = {
  product_variant_id: string
  quantity: number
  amount: number
  item_condition?: ItemCondition | null
  dokkan_product_variants?: VariantInfo | null
}

type ExchangeItem = {
  id: string
  product_variant_id: string
  quantity: number
  unit_price: number
  amount?: number
  dokkan_product_variants?: VariantInfo | null
}

type SaleReturn = {
  id: string
  sale_id: string
  branch_id: string
  return_type?: string | null
  refund_amount: number
  applied_to_balance: number
  refund_method: string | null
  exchange_difference?: number | null
  exchange_payment_method?: string | null
  exchange_difference_direction?: string | null
  notes: string | null
  created_at: string
  dokkan_sale_return_items: ReturnItem[]
  dokkan_sale_return_exchange_items?: ExchangeItem[]
  original_sale?: Sale | null
}

type ExchangeProduct = {
  id: string
  productId: string
  name: string
  sku?: string | null
  barcode?: string | null
  size?: string | null
  color?: string | null
  price: number
  stockByBranch: Record<string, number>
}

type ExchangeSettlement = {
  id: string
  sale_id: string
  branch_id: string
  return_id: string
  settlement_type: 'collected' | 'refunded' | string
  amount: number
  payment_method: string
  created_at: string
}

type Props = {
  sales: Sale[]
  returns: SaleReturn[]
  userRole: string | null
  exchangeProducts?: ExchangeProduct[]
  exchangeSettlements?: ExchangeSettlement[]
}

type AttemptItem = {
  variantId: string
  quantity: number
  itemCondition?: ItemCondition
}

type PendingAttempt =
  | {
      type: 'return'
      saleId: string
      branchId: string
      items: AttemptItem[]
      refundMethod: PaymentMethod
      notes: string
      idempotencyKey: string
    }
  | {
      type: 'exchange'
      saleId: string
      branchId: string
      returnItems: AttemptItem[]
      exchangeItems: AttemptItem[]
      settlementMethod: PaymentMethod
      notes: string
      idempotencyKey: string
    }

const money = (value: number) => new Intl.NumberFormat('ar-EG', {
  style: 'currency',
  currency: 'EGP',
  maximumFractionDigits: 2,
}).format(Number(value || 0))

const date = (value: string) => new Date(value).toLocaleString('ar-EG', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

const paymentLabel = (method?: string | null) => {
  if (method === 'cash') return 'نقدي'
  if (method === 'card') return 'بطاقة'
  if (method === 'transfer') return 'تحويل بنكي'
  return 'غير محدد'
}

const operationLabel = (type?: string | null) =>
  type === 'exchange' ? 'استبدال' : 'مرتجع'

const itemName = (variant?: VariantInfo | null) =>
  variant?.dokkan_products?.name || 'منتج'

const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c] || c))

function makeIdempotencyKey() {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function DifferenceText({
  direction,
  amount,
}: {
  direction?: string | null
  amount?: number | null
}) {
  const value = Number(amount || 0)

  if (!value || direction === 'even') {
    return <span>لا يوجد فرق سعر</span>
  }

  if (direction === 'customer_pays') {
    return <span>العميل يدفع {money(value)}</span>
  }

  if (direction === 'customer_refund') {
    return <span>يُرد للعميل {money(value)}</span>
  }

  return <span>{money(value)}</span>
}

export default function ReturnsManagementPage({
  sales,
  returns,
  userRole,
  exchangeProducts = [],
  exchangeSettlements = [],
}: Props) {
  const router = useRouter()

  const [search, setSearch] = useState('')
  const [selectedSaleId, setSelectedSaleId] = useState('')
  const [operationType, setOperationType] = useState<OperationType>('return')
  const [returnQuantities, setReturnQuantities] = useState<Record<string, string>>({})
  const [returnConditions, setReturnConditions] = useState<Record<string, ItemCondition>>({})
  const [exchangeQuantities, setExchangeQuantities] = useState<Record<string, string>>({})
  const [exchangeSearch, setExchangeSearch] = useState('')
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('cash')
  const [settlementMethod, setSettlementMethod] = useState<PaymentMethod>('cash')
  const [notes, setNotes] = useState('')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [success, setSuccess] = useState('')
  const [pendingAttempt, setPendingAttempt] = useState<PendingAttempt | null>(null)

  const selectedSale = sales.find((sale) => sale.id === selectedSaleId)

  const visibleSales = useMemo(() => {
    const query = search.trim().toLowerCase()

    if (!query) return sales.slice(0, 30)

    return sales.filter((sale) => {
      const customer = sale.dokkan_customers?.name || 'عميل نقدي'
      const phone = sale.dokkan_customers?.phone || ''

      return customer.toLowerCase().includes(query) ||
        phone.toLowerCase().includes(query) ||
        sale.id.toLowerCase().includes(query)
    }).slice(0, 30)
  }, [sales, search])

  const returnedQuantities = useMemo(() => {
    const totals: Record<string, number> = {}

    if (!selectedSale) return totals

    for (const record of returns) {
      if (record.sale_id !== selectedSale.id) continue

      for (const item of record.dokkan_sale_return_items || []) {
        totals[item.product_variant_id] =
          (totals[item.product_variant_id] || 0) +
          Number(item.quantity || 0)
      }
    }

    return totals
  }, [returns, selectedSale])

  const saleItems = useMemo(() => {
    if (!selectedSale) return []

    const grouped = new Map<string, {
      variantId: string
      name: string
      sku: string
      size: string
      color: string
      quantity: number
      unitPrice: number
      discount: number
    }>()

    for (const item of selectedSale.dokkan_sale_items || []) {
      const variantId = item.product_variant_id
      const variant = item.dokkan_product_variants
      const existing = grouped.get(variantId)

      if (existing) {
        existing.quantity += Number(item.quantity || 0)
        existing.discount += Number(item.discount || 0)
      } else {
        grouped.set(variantId, {
          variantId,
          name: itemName(variant),
          sku: variant?.sku || '',
          size: variant?.size || '',
          color: variant?.color || '',
          quantity: Number(item.quantity || 0),
          unitPrice: Number(item.unit_price || 0),
          discount: Number(item.discount || 0),
        })
      }
    }

    return Array.from(grouped.values()).map((item) => ({
      ...item,
      alreadyReturned: returnedQuantities[item.variantId] || 0,
      available: Math.max(
        0,
        item.quantity - (returnedQuantities[item.variantId] || 0)
      ),
    }))
  }, [selectedSale, returnedQuantities])

  const availableExchangeProducts = useMemo(() => {
    if (!selectedSale) return []

    const query = exchangeSearch.trim().toLowerCase()

    return exchangeProducts.filter((product) => {
      const stock = Number(
        product.stockByBranch?.[selectedSale.branch_id] || 0
      )

      if (stock <= 0) return false
      if (!query) return true

      return product.name.toLowerCase().includes(query) ||
        String(product.sku || '').toLowerCase().includes(query) ||
        String(product.barcode || '').toLowerCase().includes(query)
    }).slice(0, 100)
  }, [exchangeProducts, selectedSale, exchangeSearch])

  const selectedReturns = returns.filter(
    (record) => record.sale_id === selectedSaleId
  )

  const totalReturnQuantity = saleItems.reduce(
    (sum, item) => sum + item.available,
    0
  )

  const hasReturnQuantities = saleItems.some(
    (item) => Number(returnQuantities[item.variantId] || 0) > 0
  )

  // الاحتفاظ بالأصناف البديلة المختارة عند تغيير البحث.
  const selectedExchangeProducts = useMemo(() => {
    if (!selectedSale) return []

    return exchangeProducts
      .filter((product) => Number(exchangeQuantities[product.id] || 0) > 0)
      .map((product) => ({
        ...product,
        selectedQuantity: Number(exchangeQuantities[product.id] || 0),
        availableStock: Number(
          product.stockByBranch?.[selectedSale.branch_id] || 0
        ),
      }))
  }, [exchangeProducts, exchangeQuantities, selectedSale])

  const hasExchangeQuantities = selectedExchangeProducts.length > 0

  const selectedExchangeTotal = selectedExchangeProducts.reduce(
    (total, product) =>
      total + product.selectedQuantity * Number(product.price || 0),
    0
  )

  const selectedReturnQuantity = saleItems.reduce(
    (total, item) =>
      total + Math.max(0, Number(returnQuantities[item.variantId] || 0)),
    0
  )

  function resetForm() {
    setReturnQuantities({})
    setReturnConditions({})
    setExchangeQuantities({})
    setExchangeSearch('')
    setNotes('')
    setMessage('')
    setSuccess('')
    setPendingAttempt(null)
  }

  function selectSale(saleId: string) {
    if (pendingAttempt || loading) return

    setSelectedSaleId(saleId)
    resetForm()
  }

  function changeOperationType(value: OperationType) {
    if (pendingAttempt || loading) return

    setOperationType(value)
    setReturnQuantities({})
    setReturnConditions({})
    setExchangeQuantities({})
    setMessage('')
    setSuccess('')
  }

  function updateReturnQuantity(variantId: string, value: string) {
    if (pendingAttempt || loading) return

    setReturnQuantities((current) => ({
      ...current,
      [variantId]: value,
    }))
  }

  function updateReturnCondition(
    variantId: string,
    value: ItemCondition
  ) {
    if (pendingAttempt || loading) return

    setReturnConditions((current) => ({
      ...current,
      [variantId]: value,
    }))
  }

  function updateExchangeQuantity(variantId: string, value: string) {
    if (pendingAttempt || loading) return

    setExchangeQuantities((current) => ({
      ...current,
      [variantId]: value,
    }))
  }

  async function submitRequest() {
    if (loading) return

    let attempt = pendingAttempt

    if (!attempt) {
      if (!selectedSale) {
        setMessage('اختر الفاتورة أولًا')
        return
      }

      const returnItems = saleItems.map((item) => ({
        variantId: item.variantId,
        quantity: Number(returnQuantities[item.variantId] || 0),
        available: item.available,
        itemCondition:
          returnConditions[item.variantId] || 'sellable' as ItemCondition,
      })).filter((item) => item.quantity > 0)

      if (!returnItems.length) {
        setMessage('حدد صنفًا واحدًا على الأقل من الفاتورة')
        return
      }

      if (returnItems.some((item) =>
        !Number.isFinite(item.quantity) ||
        item.quantity <= 0 ||
        item.quantity > item.available
      )) {
        setMessage('راجع كميات الأصناف المرتجعة')
        return
      }

      if (operationType === 'return') {
        attempt = {
          type: 'return',
          saleId: selectedSale.id,
          branchId: selectedSale.branch_id,
          items: returnItems.map(({
            variantId,
            quantity,
            itemCondition,
          }) => ({
            variantId,
            quantity,
            itemCondition,
          })),
          refundMethod,
          notes,
          idempotencyKey: makeIdempotencyKey(),
        }
      } else {
        const exchangeItems = selectedExchangeProducts.map((product) => ({
          variantId: product.id,
          quantity: product.selectedQuantity,
          available: product.availableStock,
        }))

        if (!exchangeItems.length) {
          setMessage('حدد صنفًا بديلًا واحدًا على الأقل')
          return
        }

        if (exchangeItems.some((item) =>
          !Number.isFinite(item.quantity) ||
          item.quantity <= 0 ||
          item.quantity > item.available
        )) {
          setMessage('راجع كميات الأصناف البديلة المتاحة بالمخزون')
          return
        }

        attempt = {
          type: 'exchange',
          saleId: selectedSale.id,
          branchId: selectedSale.branch_id,
          returnItems: returnItems.map(({
            variantId,
            quantity,
            itemCondition,
          }) => ({
            variantId,
            quantity,
            itemCondition,
          })),
          exchangeItems: exchangeItems.map(({
            variantId,
            quantity,
          }) => ({
            variantId,
            quantity,
          })),
          settlementMethod,
          notes,
          idempotencyKey: makeIdempotencyKey(),
        }
      }

      setPendingAttempt(attempt)
    }

    setLoading(true)
    setMessage('')
    setSuccess('')

    try {
      const result = attempt.type === 'return'
        ? await createSaleReturn({
            saleId: attempt.saleId,
            branchId: attempt.branchId,
            items: attempt.items,
            refundMethod: attempt.refundMethod,
            notes: attempt.notes,
            idempotencyKey: attempt.idempotencyKey,
          })
        : await createSaleExchange({
            saleId: attempt.saleId,
            branchId: attempt.branchId,
            returnItems: attempt.returnItems,
            exchangeItems: attempt.exchangeItems,
            settlementMethod: attempt.settlementMethod,
            notes: attempt.notes,
            idempotencyKey: attempt.idempotencyKey,
          })

      if (!result.ok) {
        setMessage(
          result.retryable
            ? `${result.message}. استخدم إعادة المحاولة بنفس العملية.`
            : result.message
        )

        if (!result.retryable) {
          setPendingAttempt(null)
        }

        return
      }

      setSuccess(
        `تم تنفيذ ${attempt.type === 'exchange' ? 'الاستبدال' : 'المرتجع'} مباشرة بنجاح. رقم العملية: ${result.requestId}`
      )

      setPendingAttempt(null)
      setReturnQuantities({})
      setReturnConditions({})
      setExchangeQuantities({})
      setExchangeSearch('')
      setNotes('')

      router.refresh()
    } catch {
      setMessage(
        'تعذر تأكيد النتيجة بسبب الاتصال. استخدم إعادة المحاولة بنفس العملية، ولا تنشئ عملية جديدة.'
      )
    } finally {
      setLoading(false)
    }
  }

  function printReturn(record: SaleReturn) {
    const originalSale = record.original_sale

    if (!originalSale) {
      setMessage('تعذر طباعة الإيصال: بيانات الفاتورة الأصلية غير متاحة.')
      return
    }

    const popup = window.open('', '_blank', 'width=900,height=750')

    if (!popup) {
      setMessage('اسمح بفتح النوافذ المنبثقة حتى تتمكن من طباعة الإيصال.')
      return
    }

    const returnedRows = (
      record.dokkan_sale_return_items || []
    ).map((item, index) => `
      <tr>
        <td>${index + 1}</td>
        <td>${escapeHtml(itemName(item.dokkan_product_variants))}</td>
        <td>${escapeHtml(item.quantity)}</td>
        <td>${escapeHtml(item.item_condition === 'damaged' ? 'تالف' : 'صالح للبيع')}</td>
        <td>${escapeHtml(money(item.amount))}</td>
      </tr>
    `).join('')

    const exchangeRows = (
      record.dokkan_sale_return_exchange_items || []
    ).map((item, index) => `
      <tr>
        <td>${index + 1}</td>
        <td>${escapeHtml(itemName(item.dokkan_product_variants))}</td>
        <td>${escapeHtml(item.quantity)}</td>
        <td>${escapeHtml(money(item.amount ?? item.unit_price * item.quantity))}</td>
      </tr>
    `).join('')

    const isExchange = record.return_type === 'exchange'

    const differenceLabel =
      record.exchange_difference_direction === 'customer_pays'
        ? 'المبلغ المستحق من العميل'
        : record.exchange_difference_direction === 'customer_refund'
          ? 'المبلغ المردود للعميل'
          : 'فرق السعر'

    const receiptHtml = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8" />
<title>${isExchange ? 'إيصال استبدال' : 'فاتورة مرتجع'}</title>
<style>
body{font-family:Tahoma,Arial,sans-serif;padding:24px;color:#142B45}
.receipt{max-width:760px;margin:auto}
h1,.center{text-align:center}
h1{color:#142B45}
.notice{background:#F0FAF9;border:1px solid #159B9B;color:#142B45;padding:12px;text-align:center;margin:18px 0;font-weight:bold}
.info{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.info div{border:1px solid #dbe7e9;padding:10px;border-radius:8px}
table{width:100%;border-collapse:collapse;margin-top:16px}
th,td{border:1px solid #dbe7e9;padding:10px;text-align:right}
th{background:#F0FAF9;color:#142B45}
.total{margin-top:20px;font-weight:bold;font-size:18px;color:#142B45}
button{padding:10px 20px;margin-bottom:20px;background:#142B45;color:white;border:0;border-radius:8px;cursor:pointer}
@media print{button{display:none}}
</style>
</head>
<body>
<div class="receipt">
<div class="center">
<button onclick="window.print()">طباعة الإيصال</button>
<h1>${isExchange ? 'إيصال استبدال' : 'فاتورة مرتجع'}</h1>
</div>

<div class="notice">
${isExchange
  ? 'إيصال استبدال مرتبط بفاتورة البيع الأصلية'
  : 'إيصال مرتجع — ليس فاتورة بيع'}
</div>

<div class="info">
<div>رقم العملية: <strong>${escapeHtml(record.id)}</strong></div>
<div>التاريخ: <strong>${escapeHtml(date(record.created_at))}</strong></div>
<div>الفاتورة الأصلية: <strong>${escapeHtml(originalSale.id)}</strong></div>
<div>العميل: <strong>${escapeHtml(originalSale.dokkan_customers?.name || 'عميل نقدي')}</strong></div>
<div>الهاتف: <strong>${escapeHtml(originalSale.dokkan_customers?.phone || '—')}</strong></div>
<div>الفرع: <strong>${escapeHtml(originalSale.dokkan_branches?.name || '—')}</strong></div>
</div>

<h3>الأصناف المرتجعة</h3>
<table>
<thead>
<tr><th>م</th><th>الصنف</th><th>الكمية</th><th>الحالة</th><th>القيمة</th></tr>
</thead>
<tbody>
${returnedRows || '<tr><td colspan="5">لا توجد أصناف</td></tr>'}
</tbody>
</table>

${isExchange ? `
<h3>الأصناف البديلة</h3>
<table>
<thead>
<tr><th>م</th><th>الصنف</th><th>الكمية</th><th>القيمة</th></tr>
</thead>
<tbody>
${exchangeRows || '<tr><td colspan="4">لا توجد أصناف بديلة</td></tr>'}
</tbody>
</table>
<p class="total">
${escapeHtml(differenceLabel)}:
${escapeHtml(money(record.exchange_difference || 0))}
</p>
<p>طريقة التسوية: ${escapeHtml(paymentLabel(record.exchange_payment_method))}</p>
` : `
<p>المبلغ المردود: <strong>${escapeHtml(money(record.refund_amount))}</strong></p>
<p>المخصوم من رصيد العميل: <strong>${escapeHtml(money(record.applied_to_balance))}</strong></p>
<p>طريقة الرد: <strong>${escapeHtml(paymentLabel(record.refund_method))}</strong></p>
`}

${record.notes ? `<p>ملاحظات: ${escapeHtml(record.notes)}</p>` : ''}
</div>
</body>
</html>`

    popup.document.open()
    popup.document.write(receiptHtml)
    popup.document.close()
    popup.focus()

    setMessage('')
  }

  const selectClass =
    'mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-normal focus:border-[#159B9B] focus:outline-none focus:ring-2 focus:ring-[#159B9B]/10'

  const inputClass =
    'w-full rounded-xl border border-slate-200 bg-white px-3 py-3 outline-none transition focus:border-[#159B9B] focus:ring-2 focus:ring-[#159B9B]/10 disabled:bg-slate-100'

  return (
    <div dir="rtl" className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <RotateCcw className="text-[#159B9B]" size={25} />
            <h2 className="text-2xl font-extrabold text-[#142B45]">
              المرتجعات والاستبدال
            </h2>
          </div>
          <p className="mt-2 text-sm text-slate-500">
            تنفيذ المرتجع والاستبدال مباشرة أمام العميل، مع حفظ سجل العمليات
          </p>
        </div>

        <div className="rounded-xl border border-[#159B9B]/20 bg-[#F0FAF9] px-4 py-3 text-sm font-bold text-[#142B45]">
          {returns.length} عملية منفذة
        </div>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="mb-4 font-extrabold text-[#142B45]">
          تنفيذ مرتجع أو استبدال جديد
        </h3>

        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => changeOperationType('return')}
            disabled={Boolean(pendingAttempt) || loading}
            className={`rounded-xl border p-4 text-right transition ${
              operationType === 'return'
                ? 'border-[#159B9B] bg-[#F0FAF9] text-[#142B45] shadow-sm'
                : 'border-slate-200 text-slate-700 hover:border-[#159B9B]/50 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center gap-2 font-bold">
              <RotateCcw size={18} className="text-[#159B9B]" />
              مرتجع مباشر
            </div>
            <p className="mt-1 text-xs text-slate-500">
              تحديد حالة الصنف وطريقة رد المبلغ ثم التنفيذ
            </p>
          </button>

          <button
            type="button"
            onClick={() => changeOperationType('exchange')}
            disabled={Boolean(pendingAttempt) || loading}
            className={`rounded-xl border p-4 text-right transition ${
              operationType === 'exchange'
                ? 'border-[#159B9B] bg-[#F0FAF9] text-[#142B45] shadow-sm'
                : 'border-slate-200 text-slate-700 hover:border-[#159B9B]/50 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center gap-2 font-bold">
              <ArrowLeftRight size={18} className="text-[#159B9B]" />
              استبدال مباشر
            </div>
            <p className="mt-1 text-xs text-slate-500">
              اختيار البديل وتسوية فرق السعر فورًا
            </p>
          </button>
        </div>

        <label className="mb-2 block text-sm font-bold text-[#142B45]">
          البحث عن فاتورة
        </label>

        <div className="relative mb-3">
          <Search size={18} className="absolute right-3 top-3 text-[#159B9B]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            disabled={Boolean(pendingAttempt) || loading}
            placeholder="رقم الفاتورة أو اسم العميل أو الهاتف..."
            className={`${inputClass} pr-10`}
          />
        </div>

        <div className="mb-5 max-h-64 space-y-2 overflow-y-auto">
          {visibleSales.map((sale) => (
            <button
              key={sale.id}
              type="button"
              onClick={() => selectSale(sale.id)}
              disabled={Boolean(pendingAttempt) || loading}
              className={`w-full rounded-xl border p-3 text-right transition ${
                selectedSaleId === sale.id
                  ? 'border-[#159B9B] bg-[#F0FAF9]'
                  : 'border-slate-200 hover:border-[#159B9B]/40 hover:bg-slate-50'
              }`}
            >
              <div className="flex flex-wrap justify-between gap-2">
                <span className="font-bold text-[#142B45]">
                  فاتورة #{sale.id.slice(0, 8)}
                </span>
                <span className="text-xs text-slate-500">
                  {date(sale.created_at)}
                </span>
              </div>

              <div className="mt-1 text-xs text-slate-500">
                {sale.dokkan_customers?.name || 'عميل نقدي'}
                {' — '}
                {sale.dokkan_branches?.name || 'الفرع'}
                {' — '}
                {money(Number(sale.total))}
              </div>
            </button>
          ))}

          {visibleSales.length === 0 && (
            <p className="py-4 text-center text-sm text-slate-400">
              لا توجد فواتير مطابقة للبحث
            </p>
          )}
        </div>

        {selectedSale && (
          <>
            <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                <p className="text-xs text-slate-500">إجمالي الفاتورة</p>
                <p className="mt-2 font-extrabold text-[#142B45]">
                  {money(Number(selectedSale.total))}
                </p>
              </div>

              <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                <p className="text-xs text-slate-500">المبلغ المدفوع</p>
                <p className="mt-2 font-extrabold text-[#142B45]">
                  {money(Number(selectedSale.amount_paid))}
                </p>
              </div>

              <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                <p className="text-xs text-slate-500">المبلغ المتبقي</p>
                <p className="mt-2 font-extrabold text-[#142B45]">
                  {money(Number(selectedSale.remaining))}
                </p>
              </div>

              <div className="rounded-xl border border-[#159B9B]/20 bg-[#F0FAF9] p-4">
                <p className="text-xs text-slate-500">الكميات المتاحة للمرتجع</p>
                <p className="mt-2 font-extrabold text-[#142B45]">
                  {totalReturnQuantity}
                </p>
              </div>
            </div>

            <div className="mb-4 flex items-center gap-2">
              <Package className="text-[#159B9B]" />
              <h4 className="font-extrabold text-[#142B45]">أصناف الفاتورة</h4>
            </div>

            <div className="space-y-3">
              {saleItems.map((item) => {
                const quantitySelected =
                  Number(returnQuantities[item.variantId] || 0) > 0

                return (
                  <div
                    key={item.variantId}
                    className="grid gap-3 rounded-xl border border-slate-100 p-4 transition hover:border-[#159B9B]/30 sm:grid-cols-[1fr_auto_auto]"
                  >
                    <div>
                      <p className="font-bold text-[#142B45]">{item.name}</p>

                      <p className="mt-1 text-xs text-slate-500">
                        {[
                          item.sku && `كود: ${item.sku}`,
                          item.size && `المقاس: ${item.size}`,
                          item.color && `اللون: ${item.color}`,
                        ].filter(Boolean).join(' — ') || 'بدون تفاصيل إضافية'}
                      </p>

                      <p className="mt-2 text-xs text-slate-500">
                        المباع: {item.quantity}
                        {' — '}
                        المرتجع سابقًا: {item.alreadyReturned}
                      </p>

                      {quantitySelected && (
                        <div className="mt-3 max-w-xs">
                          <label className="mb-1 block text-xs font-bold text-[#142B45]">
                            حالة الصنف عند استلامه
                          </label>

                          <select
                            value={returnConditions[item.variantId] || 'sellable'}
                            onChange={(e) =>
                              updateReturnCondition(
                                item.variantId,
                                e.target.value as ItemCondition
                              )
                            }
                            disabled={Boolean(pendingAttempt) || loading}
                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#159B9B] focus:outline-none"
                          >
                            <option value="sellable">
                              صالح للبيع — يضاف للمخزون المتاح
                            </option>
                            <option value="damaged">
                              تالف — يسجل دون إضافته للمخزون المتاح
                            </option>
                          </select>
                        </div>
                      )}
                    </div>

                    <div className="self-center text-sm">
                      <p className="text-slate-500">المتاح</p>
                      <p className="mt-1 font-extrabold text-[#142B45]">
                        {item.available}
                      </p>
                    </div>

                    <div className="self-center">
                      <label className="mb-1 block text-xs font-bold text-slate-500">
                        كمية {operationType === 'exchange'
                          ? 'الصنف المرتجع'
                          : 'المرتجع'}
                      </label>

                      <input
                        type="number"
                        min="0"
                        max={item.available}
                        step="0.01"
                        disabled={
                          item.available <= 0 ||
                          Boolean(pendingAttempt) ||
                          loading
                        }
                        value={returnQuantities[item.variantId] || ''}
                        onChange={(e) =>
                          updateReturnQuantity(item.variantId, e.target.value)
                        }
                        placeholder="0"
                        className="w-28 rounded-lg border border-slate-200 px-3 py-2 text-center outline-none transition focus:border-[#159B9B] focus:ring-2 focus:ring-[#159B9B]/10 disabled:bg-slate-100"
                      />
                    </div>
                  </div>
                )
              })}
            </div>

            {operationType === 'exchange' && (
              <div className="mt-6 border-t border-slate-100 pt-5">
                <div className="mb-3 flex items-center gap-2">
                  <ArrowLeftRight className="text-[#159B9B]" />
                  <h4 className="font-extrabold text-[#142B45]">
                    اختيار الأصناف البديلة
                  </h4>
                </div>

                <input
                  value={exchangeSearch}
                  onChange={(e) => setExchangeSearch(e.target.value)}
                  disabled={Boolean(pendingAttempt) || loading}
                  placeholder="ابحث باسم المنتج أو الكود أو الباركود..."
                  className={`${inputClass} mb-3`}
                />

                {availableExchangeProducts.length === 0 ? (
                  <p className="rounded-xl border border-orange-100 bg-orange-50 p-4 text-sm text-orange-800">
                    لا توجد أصناف بديلة متاحة في مخزون هذا الفرع حسب البيانات المحملة.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {availableExchangeProducts.map((product) => {
                      const stock = Number(
                        product.stockByBranch?.[selectedSale.branch_id] || 0
                      )

                      return (
                        <div
                          key={product.id}
                          className="grid gap-3 rounded-xl border border-slate-100 p-4 transition hover:border-[#159B9B]/30 sm:grid-cols-[1fr_auto_auto]"
                        >
                          <div>
                            <p className="font-bold text-[#142B45]">
                              {product.name}
                            </p>

                            <p className="mt-1 text-xs text-slate-500">
                              {[
                                product.sku && `كود: ${product.sku}`,
                                product.size && `المقاس: ${product.size}`,
                                product.color && `اللون: ${product.color}`,
                              ].filter(Boolean).join(' — ') || 'بدون تفاصيل إضافية'}
                            </p>

                            <p className="mt-2 text-sm font-bold text-[#159B9B]">
                              {money(product.price)}
                            </p>
                          </div>

                          <div className="self-center text-sm">
                            <p className="text-slate-500">المتاح بالفرع</p>
                            <p className="mt-1 font-extrabold text-[#142B45]">
                              {stock}
                            </p>
                          </div>

                          <div className="self-center">
                            <label className="mb-1 block text-xs font-bold text-slate-500">
                              كمية البديل
                            </label>

                            <input
                              type="number"
                              min="0"
                              max={stock}
                              step="0.01"
                              disabled={Boolean(pendingAttempt) || loading}
                              value={exchangeQuantities[product.id] || ''}
                              onChange={(e) =>
                                updateExchangeQuantity(product.id, e.target.value)
                              }
                              placeholder="0"
                              className="w-28 rounded-lg border border-slate-200 px-3 py-2 text-center outline-none transition focus:border-[#159B9B] focus:ring-2 focus:ring-[#159B9B]/10 disabled:bg-slate-100"
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}

                {selectedExchangeProducts.length > 0 && (
                  <div className="mt-4 rounded-xl border border-[#159B9B]/20 bg-[#F0FAF9] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h5 className="font-extrabold text-[#142B45]">
                        الأصناف البديلة المختارة
                      </h5>

                      <span className="text-sm font-extrabold text-[#159B9B]">
                        إجمالي قيمة البدائل: {money(selectedExchangeTotal)}
                      </span>
                    </div>

                    <div className="mt-3 space-y-2">
                      {selectedExchangeProducts.map((product) => (
                        <div
                          key={product.id}
                          className="flex flex-wrap items-center justify-between gap-2 border-b border-[#159B9B]/10 py-2 text-sm last:border-0"
                        >
                          <span className="text-[#142B45]">
                            {product.name} × {product.selectedQuantity}
                          </span>

                          <span className="font-bold text-[#142B45]">
                            {money(
                              product.selectedQuantity * Number(product.price || 0)
                            )}
                          </span>
                        </div>
                      ))}
                    </div>

                    <p className="mt-3 text-xs leading-6 text-slate-600">
                      قيمة البدائل للمعاينة فقط. فرق السعر النهائي يُحسب داخل قاعدة البيانات اعتمادًا على قيمة الأصناف المرتجعة والفاتورة والمرتجعات السابقة، ثم يتم تحصيله أو رده بالطريقة المحددة.
                    </p>
                  </div>
                )}
              </div>
            )}

            <div className="mt-6 border-t border-slate-100 pt-5">
              <h4 className="mb-4 font-extrabold text-[#142B45]">
                بيانات التنفيذ
              </h4>

              <div className="grid gap-4 sm:grid-cols-2">
                {operationType === 'return' ? (
                  <label className="text-sm font-bold text-[#142B45]">
                    طريقة رد المبلغ

                    <select
                      value={refundMethod}
                      disabled={Boolean(pendingAttempt) || loading}
                      onChange={(e) =>
                        setRefundMethod(e.target.value as PaymentMethod)
                      }
                      className={selectClass}
                    >
                      <option value="cash">نقدي</option>
                      <option value="card">بطاقة</option>
                      <option value="transfer">تحويل بنكي</option>
                    </select>
                  </label>
                ) : (
                  <label className="text-sm font-bold text-[#142B45]">
                    طريقة تسوية فرق السعر (عند وجود فرق)

                    <select
                      value={
                        pendingAttempt?.type === 'exchange'
                          ? pendingAttempt.settlementMethod
                          : settlementMethod
                      }
                      disabled={Boolean(pendingAttempt) || loading}
                      onChange={(e) =>
                        setSettlementMethod(e.target.value as PaymentMethod)
                      }
                      className={selectClass}
                    >
                      <option value="cash">نقدي</option>
                      <option value="card">بطاقة</option>
                      <option value="transfer">تحويل بنكي</option>
                    </select>

                    <span className="mt-1 block text-xs font-normal text-slate-500">
                      تُستخدم عند تحصيل فرق من العميل أو رد فرق له. إذا لم يوجد فرق فلن تُجرى تسوية مالية.
                    </span>
                  </label>
                )}

                <label className="text-sm font-bold text-[#142B45]">
                  ملاحظات العملية

                  <input
                    value={pendingAttempt?.notes ?? notes}
                    disabled={Boolean(pendingAttempt) || loading}
                    onChange={(e) => setNotes(e.target.value)}
                    maxLength={1000}
                    placeholder="سبب الإرجاع أو الاستبدال..."
                    className={`${inputClass} mt-2 font-normal`}
                  />
                </label>
              </div>

              <p className="mt-4 rounded-xl border border-[#159B9B]/15 bg-[#F0FAF9] p-3 text-xs leading-6 text-[#142B45]">
                عند التأكيد ينفذ الكاشير العملية مباشرة دون انتظار موافقة مدير. الصنف الصالح للبيع يعود إلى مخزون الفرع، أما التالف فيسجل كمرتجع تالف دون إضافته إلى المخزون المتاح. وفي الاستبدال يعاد التحقق من مخزون البديل داخل قاعدة البيانات، ويُحسب فرق السعر النهائي وتتم تسويته ضمن نفس العملية.
              </p>

              {(hasReturnQuantities ||
                (operationType === 'exchange' && hasExchangeQuantities)) && (
                <div className="mt-3 rounded-xl border border-[#159B9B]/25 bg-white p-3 text-sm">
                  <p className="font-extrabold text-[#142B45]">
                    ملخص قبل التنفيذ
                  </p>

                  <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-slate-600">
                    <span>
                      كمية المرتجع:
                      {' '}
                      <b className="text-[#142B45]">
                        {selectedReturnQuantity}
                      </b>
                    </span>

                    {operationType === 'exchange' && (
                      <>
                        <span>
                          عدد أصناف البديل:
                          {' '}
                          <b className="text-[#142B45]">
                            {selectedExchangeProducts.length}
                          </b>
                        </span>

                        <span>
                          قيمة البدائل:
                          {' '}
                          <b className="text-[#142B45]">
                            {money(selectedExchangeTotal)}
                          </b>
                        </span>
                      </>
                    )}
                  </div>
                </div>
              )}

              {pendingAttempt && (
                <div className="mt-4 rounded-xl border border-orange-200 bg-orange-50 p-3 text-sm leading-6 text-orange-800">
                  توجد محاولة تنفيذ لم يتم تأكيد نتيجتها بعد. أعد المحاولة بنفس العملية ولا تنشئ عملية جديدة.
                </div>
              )}

              {message && (
                <div className="mt-4 flex items-center gap-2 rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">
                  <AlertCircle size={18} />
                  {message}
                </div>
              )}

              {success && (
                <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-700">
                  <CheckCircle2 size={18} />
                  {success}
                </div>
              )}

              <button
                type="button"
                onClick={submitRequest}
                disabled={
                  loading ||
                  (!pendingAttempt &&
                    (!hasReturnQuantities ||
                      (operationType === 'exchange' && !hasExchangeQuantities)))
                }
                className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-[#142B45] px-5 py-3 font-bold text-white shadow-sm transition hover:bg-[#0F2238] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
              >
                {loading ? (
                  <>
                    <Loader2 className="animate-spin" size={18} />
                    جارٍ تنفيذ العملية...
                  </>
                ) : (
                  <>
                    {operationType === 'exchange'
                      ? <ArrowLeftRight size={18} />
                      : <RotateCcw size={18} />}

                    {pendingAttempt
                      ? 'إعادة محاولة نفس العملية'
                      : operationType === 'exchange'
                        ? 'تأكيد وتنفيذ الاستبدال'
                        : 'تأكيد وتنفيذ المرتجع'}
                  </>
                )}
              </button>
            </div>
          </>
        )}
      </section>

      {selectedReturns.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="mb-4 font-extrabold text-[#142B45]">
            سجل العمليات المرتبطة بالفاتورة
          </h3>

          <div className="space-y-3">
            {selectedReturns.map((record) => {
              const isExchange = record.return_type === 'exchange'

              return (
                <div
                  key={record.id}
                  className="rounded-xl border border-slate-100 p-4 transition hover:border-[#159B9B]/30"
                >
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="text-sm font-bold text-[#142B45]">
                      {operationLabel(record.return_type)} #{record.id.slice(0, 8)}
                    </span>

                    <span className="text-xs text-slate-500">
                      {date(record.created_at)}
                    </span>
                  </div>

                  <div className="mt-3 space-y-2 text-xs text-slate-500">
                    {(record.dokkan_sale_return_items || []).map((item, index) => (
                      <p key={`${record.id}-${index}`}>
                        {itemName(item.dokkan_product_variants)}
                        {' × '}
                        {item.quantity}
                        {' — '}
                        {item.item_condition === 'damaged'
                          ? 'تالف'
                          : 'صالح للبيع'}
                      </p>
                    ))}
                  </div>

                  {isExchange ? (
                    <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                      <p className="text-slate-600">
                        فرق السعر:
                        {' '}
                        <b className="text-[#142B45]">
                          <DifferenceText
                            direction={record.exchange_difference_direction}
                            amount={record.exchange_difference}
                          />
                        </b>
                      </p>

                      <p className="text-slate-600">
                        طريقة التسوية:
                        {' '}
                        <b className="text-[#142B45]">
                          {paymentLabel(record.exchange_payment_method)}
                        </b>
                      </p>
                    </div>
                  ) : (
                    <div className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
                      <p className="text-slate-600">
                        رد نقدي:
                        {' '}
                        <b className="text-[#142B45]">
                          {money(Number(record.refund_amount))}
                        </b>
                      </p>

                      <p className="text-slate-600">
                        خصم من المتبقي:
                        {' '}
                        <b className="text-[#142B45]">
                          {money(Number(record.applied_to_balance))}
                        </b>
                      </p>

                      <p className="text-slate-600">
                        طريقة الرد:
                        {' '}
                        <b className="text-[#142B45]">
                          {paymentLabel(record.refund_method)}
                        </b>
                      </p>
                    </div>
                  )}

                  {record.notes && (
                    <p className="mt-2 text-xs text-slate-500">
                      ملاحظات: {record.notes}
                    </p>
                  )}

                  <div className="mt-4 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => printReturn(record)}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#142B45] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#0F2238]"
                    >
                      <Printer size={16} />
                      طباعة الإيصال
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {exchangeSettlements.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="mb-4 font-extrabold text-[#142B45]">
            سجل تسويات فروق أسعار الاستبدال
          </h3>

          <div className="space-y-3">
            {exchangeSettlements.map((settlement) => (
              <div
                key={settlement.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 p-4 transition hover:border-[#159B9B]/30"
              >
                <div>
                  <p className="font-bold text-[#142B45]">
                    {settlement.settlement_type === 'collected'
                      ? 'فرق سعر محصل من العميل'
                      : 'فرق سعر مردود للعميل'}
                  </p>

                  <p className="mt-1 text-xs text-slate-500">
                    عملية #{settlement.return_id.slice(0, 8)}
                    {' — '}
                    {date(settlement.created_at)}
                  </p>
                </div>

                <div className="text-left">
                  <p className="font-extrabold text-[#142B45]">
                    {money(Number(settlement.amount))}
                  </p>

                  <p className="mt-1 text-xs text-slate-500">
                    {paymentLabel(settlement.payment_method)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}