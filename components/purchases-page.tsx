'use client'

import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import {
  createPurchase,
  receivePurchase,
  recordSupplierPayment,
  getPurchaseDetailsAction,
} from '@/app/actions/purchases'

type Variant = {
  id: string
  sku: string | null
  size: string | null
  color: string | null
  cost: number | null
  barcode?: string | null
}

type Product = {
  id: string
  name: string
  dokkan_product_variants: Variant[]
}

type Catalog = {
  products: Product[]
  branches: { id: string; name: string }[]
  suppliers: { id: string; name: string }[]
  variantSuppliers?: Array<{
    product_variant_id: string
    supplier_id: string
    unit_cost: number
    is_default: boolean
  }>
}

type Line = {
  variant_id: string
  quantity: number
  unit_cost: number
  discount: number
}

type PurchaseInput = {
  branchId: string
  supplierId: string
  notes: string
  items: Line[]
}

type Purchase = {
  id: string
  status: string
  total: number
  amount_paid: number
  notes: string | null
  created_at: string
  supplier_id: string | null
  supplier?: { id: string; name: string } | null
}

type DetailItem = {
  id: string
  quantity: number
  received_quantity?: number
  unit_cost: number
  discount?: number
  product_name?: string | null
  variant_name?: string | null
  variant?: {
    sku?: string | null
    size?: string | null
    color?: string | null
  } | null
}

type PurchaseDetails = {
  purchase: {
    id: string
    status: string
    total_amount: number
    paid_amount: number
    remaining_amount: number
    notes: string | null
    created_at: string
    supplier?: { id: string; name: string; phone?: string | null } | null
    branch?: { id: string; name: string } | null
  }
  items: DetailItem[]
  payments: Array<{
    id: string
    amount: number
    payment_method: string
    notes?: string | null
    created_at: string
  }>
}

type PaymentAttempt = {
  key: string
  amount: number
  paymentMethod: string
  notes: string
}

type ReceiptAttempt = {
  key: string
  items: Array<{ purchase_item_id: string; quantity: number }>
}

const money = (value: number) =>
  `${Number(value || 0).toLocaleString('ar-EG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ج.م`

const statusLabels: Record<string, string> = {
  pending: 'بانتظار الاستلام',
  paid: 'مدفوعة',
  received: 'تم الاستلام بالكامل',
  partially_received: 'استلام جزئي',
  cancelled: 'ملغاة',
}

const statusClasses: Record<string, string> = {
  received: 'bg-green-50 text-green-700',
  paid: 'bg-blue-50 text-blue-700',
  cancelled: 'bg-red-50 text-red-700',
  partially_received: 'bg-amber-50 text-amber-700',
  pending: 'bg-orange-50 text-orange-700',
}

const paymentLabels: Record<string, string> = {
  cash: 'نقدي',
  card: 'بطاقة',
  transfer: 'تحويل بنكي',
}

function normalizePurchase(row: any): Purchase {
  return {
    ...row,
    id: String(row.id),
    status: String(row.status ?? 'pending'),
    total: Number(row.total ?? row.total_amount ?? 0),
    amount_paid: Number(row.amount_paid ?? row.paid_amount ?? 0),
    notes: row.notes ?? null,
    created_at: row.created_at ?? '',
    supplier_id: row.supplier_id ?? row.supplier?.id ?? null,
  }
}

function normalizeDetails(value: any): PurchaseDetails {
  const p = value?.purchase ?? value
  const items = Array.isArray(value?.items) ? value.items : (p?.items ?? [])
  const payments = Array.isArray(value?.payments) ? value.payments : (p?.payments ?? [])
  const total = Number(p?.total_amount ?? p?.total ?? 0)
  const paid = Number(p?.paid_amount ?? p?.amount_paid ?? 0)

  return {
    purchase: {
      id: String(p?.id ?? ''),
      status: String(p?.status ?? 'pending'),
      total_amount: total,
      paid_amount: paid,
      remaining_amount: Number(p?.remaining_amount ?? Math.max(0, total - paid)),
      notes: p?.notes ?? null,
      created_at: p?.created_at ?? '',
      supplier: p?.supplier ?? null,
      branch: p?.branch ?? null,
    },
    items: items.map((item: any) => ({
      ...item,
      id: String(item.id),
      quantity: Number(item.quantity ?? 0),
      received_quantity: Number(item.received_quantity ?? 0),
      unit_cost: Number(item.unit_cost ?? 0),
      discount: Number(item.discount ?? 0),
      product_name: item.product_name ?? item.variant?.product_name ?? null,
      variant_name:
        item.variant_name ??
        [item.variant?.sku, item.variant?.size, item.variant?.color]
          .filter(Boolean)
          .join(' / ') ??
        null,
    })),
    payments: payments.map((payment: any) => ({
      ...payment,
      id: String(payment.id),
      amount: Number(payment.amount ?? 0),
      payment_method: String(payment.payment_method ?? 'cash'),
    })),
  }
}

export default function PurchasesPage({
  storeId,
  initialPurchases,
  catalog,
}: {
  storeId: string
  initialPurchases: Purchase[]
  catalog: Catalog
}) {
  const router = useRouter()
  const [purchases, setPurchases] = useState(() => initialPurchases.map(normalizePurchase))
  const [branchId, setBranchId] = useState(catalog.branches[0]?.id ?? '')
  const [supplierId, setSupplierId] = useState('')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [details, setDetails] = useState<PurchaseDetails | null>(null)
  const [detailsLoading, setDetailsLoading] = useState(false)
  const [receiptQuantities, setReceiptQuantities] = useState<Record<string, number>>({})
  const [paymentAmount, setPaymentAmount] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('cash')
  const [paymentNotes, setPaymentNotes] = useState('')
  const [paymentAttempts, setPaymentAttempts] = useState<Record<string, PaymentAttempt>>({})
  const [receiptAttempts, setReceiptAttempts] = useState<Record<string, ReceiptAttempt>>({})
  const [purchaseAttempt, setPurchaseAttempt] = useState<{
    key: string
    input: PurchaseInput
    total: number
  } | null>(null)

  useEffect(() => {
    setPurchases(initialPurchases.map(normalizePurchase))
  }, [initialPurchases])

  useEffect(() => {
    try {
      const purchaseRaw = sessionStorage.getItem(`dokkan:purchase-attempt:${storeId}`)
      if (purchaseRaw) {
        const parsed = JSON.parse(purchaseRaw)
        if (parsed?.key && parsed?.input && Array.isArray(parsed.input.items)) {
          setPurchaseAttempt(parsed)
          setMessage('توجد محاولة إنشاء فاتورة سابقة لم يتم تأكيد نتيجتها. يمكنك إعادة المحاولة بأمان.')
        }
      }
      const paymentsRaw = sessionStorage.getItem(`dokkan:supplier-payment-attempts:${storeId}`)
      if (paymentsRaw) setPaymentAttempts(JSON.parse(paymentsRaw) || {})
      const receiptsRaw = sessionStorage.getItem(`dokkan:purchase-receipt-attempts:${storeId}`)
      if (receiptsRaw) setReceiptAttempts(JSON.parse(receiptsRaw) || {})
    } catch {
      setError('تعذر استعادة بعض العمليات السابقة من الجلسة الحالية.')
    }
  }, [storeId])

  const variants = useMemo(
    () =>
      catalog.products.flatMap((product) =>
        (product.dokkan_product_variants ?? []).map((variant) => ({
          ...variant,
          productName: product.name,
        }))
      ),
    [catalog.products]
  )

  const supplierCostMap = useMemo(() => {
    const map = new Map<string, number>()
    for (const relation of catalog.variantSuppliers ?? []) {
      const cost = Number(relation.unit_cost)
      if (
        relation.product_variant_id &&
        relation.supplier_id &&
        Number.isFinite(cost) &&
        cost >= 0
      ) {
        map.set(`${relation.product_variant_id}:${relation.supplier_id}`, cost)
      }
    }
    return map
  }, [catalog.variantSuppliers])

  const supplierVariants = useMemo(() => {
    if (!supplierId) return []
    return variants.filter((variant) =>
      supplierCostMap.has(`${variant.id}:${supplierId}`)
    )
  }, [variants, supplierCostMap, supplierId])

  const getSupplierName = (purchase: Purchase) =>
    purchase.supplier?.name ||
    catalog.suppliers.find((supplier) => supplier.id === purchase.supplier_id)?.name ||
    'مورد غير محدد'

  const total = lines.reduce(
    (sum, line) => sum + Math.max(0, line.quantity * line.unit_cost - line.discount),
    0
  )
  const purchasesTotal = purchases.reduce((sum, purchase) => sum + purchase.total, 0)
  const paidTotal = purchases.reduce((sum, purchase) => sum + purchase.amount_paid, 0)
  const remainingTotal = Math.max(0, purchasesTotal - paidTotal)

  const filteredPurchases = purchases.filter((purchase) => {
    const query = search.trim().toLowerCase()
    const supplier = getSupplierName(purchase).toLowerCase()
    const matchesSearch =
      !query ||
      purchase.id.toLowerCase().includes(query) ||
      supplier.includes(query) ||
      (purchase.notes ?? '').toLowerCase().includes(query)
    return matchesSearch && (statusFilter === 'all' || purchase.status === statusFilter)
  })

  const savePurchaseAttempt = (attempt: typeof purchaseAttempt) => {
    if (attempt) {
      sessionStorage.setItem(`dokkan:purchase-attempt:${storeId}`, JSON.stringify(attempt))
    } else {
      sessionStorage.removeItem(`dokkan:purchase-attempt:${storeId}`)
    }
    setPurchaseAttempt(attempt)
  }

  const savePaymentAttempts = (next: Record<string, PaymentAttempt>) => {
    sessionStorage.setItem(`dokkan:supplier-payment-attempts:${storeId}`, JSON.stringify(next))
    setPaymentAttempts(next)
  }

  const saveReceiptAttempts = (next: Record<string, ReceiptAttempt>) => {
    sessionStorage.setItem(`dokkan:purchase-receipt-attempts:${storeId}`, JSON.stringify(next))
    setReceiptAttempts(next)
  }

  const changeSupplier = (nextId: string) => {
    if (loading || purchaseAttempt) return
    setSupplierId(nextId)
    setError('')
    setMessage('')
    if (!nextId) {
      setLines([])
      return
    }
    const allowed = new Set(
      variants
        .filter((variant) => supplierCostMap.has(`${variant.id}:${nextId}`))
        .map((variant) => variant.id)
    )
    setLines((current) =>
      current
        .filter((line) => allowed.has(line.variant_id))
        .map((line) => ({
          ...line,
          unit_cost: supplierCostMap.get(`${line.variant_id}:${nextId}`) ?? 0,
        }))
    )
  }

  const addLine = () => {
    if (!supplierId) {
      setError('اختر المورد أولاً.')
      return
    }
    const first = supplierVariants[0]
    if (!first) {
      setError('لا توجد منتجات مرتبطة بهذا المورد. اربط المنتجات به من قسم المنتجات ثم الموردين.')
      return
    }
    setError('')
    setLines((current) => [
      ...current,
      {
        variant_id: first.id,
        quantity: 1,
        unit_cost: supplierCostMap.get(`${first.id}:${supplierId}`) ?? 0,
        discount: 0,
      },
    ])
  }

  const updateLine = (index: number, field: keyof Line, value: string | number) => {
    setLines((current) =>
      current.map((line, i) =>
        i === index ? { ...line, [field]: field === 'variant_id' ? value : Number(value) } as Line : line
      )
    )
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (loading) return
    setError('')
    setMessage('')

    let attempt = purchaseAttempt
    if (!attempt) {
      if (!branchId) return setError('اختر الفرع أولاً.')
      if (!supplierId) return setError('اختر المورد أولاً.')
      if (!lines.length) return setError('أضف صنفًا واحدًا على الأقل.')

      const allowed = new Set(supplierVariants.map((variant) => variant.id))
      for (const line of lines) {
        if (!allowed.has(line.variant_id)) return setError('توجد أصناف غير مرتبطة بالمورد المختار.')
        if (!Number.isFinite(line.quantity) || line.quantity <= 0) return setError('يجب أن تكون كمية كل صنف أكبر من صفر.')
        if (!Number.isFinite(line.unit_cost) || line.unit_cost < 0) return setError('راجع تكلفة الوحدة في جميع الأصناف.')
        if (!Number.isFinite(line.discount) || line.discount < 0 || line.discount > line.quantity * line.unit_cost) {
          return setError('الخصم غير صحيح. يجب ألا يتجاوز إجمالي الصنف.')
        }
      }

      const input: PurchaseInput = {
        branchId,
        supplierId,
        notes: notes.trim(),
        items: lines.map((line) => ({ ...line })),
      }
      attempt = {
        key: crypto.randomUUID(),
        input,
        total: input.items.reduce((sum, line) => sum + line.quantity * line.unit_cost - line.discount, 0),
      }
      savePurchaseAttempt(attempt)
    }

    setLoading(true)
    try {
      const purchaseId = await createPurchase(storeId, attempt.input, attempt.key)
      if (!purchaseId) throw new Error('لم يتم إرجاع رقم الفاتورة.')

      setPurchases((current) => [
        normalizePurchase({
          id: purchaseId,
          status: 'pending',
          total: attempt!.total,
          amount_paid: 0,
          notes: attempt!.input.notes,
          created_at: new Date().toISOString(),
          supplier_id: attempt!.input.supplierId,
          supplier: catalog.suppliers.find((s) => s.id === attempt!.input.supplierId),
        }),
        ...current,
      ])
      savePurchaseAttempt(null)
      setLines([])
      setSupplierId('')
      setNotes('')
      setMessage('تم إنشاء فاتورة المشتريات بنجاح.')
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء فاتورة المشتريات.')
    } finally {
      setLoading(false)
    }
  }

  const openDetails = async (purchaseId: string) => {
    setDetailsLoading(true)
    setDetails(null)
    setError('')
    try {
      const result = await getPurchaseDetailsAction(purchaseId)
      if (!result) throw new Error('لم يتم العثور على تفاصيل الفاتورة.')
      const normalized = normalizeDetails(result)
      if (!normalized.purchase.id) throw new Error('بيانات الفاتورة المسترجعة غير مكتملة.')
      setDetails(normalized)
      const next: Record<string, number> = {}
      normalized.items.forEach((item) => {
        next[item.id] = Math.max(0, item.quantity - Number(item.received_quantity ?? 0))
      })
      setReceiptQuantities(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل تفاصيل الفاتورة.')
    } finally {
      setDetailsLoading(false)
    }
  }

  const receive = async () => {
    if (!details || busy) return
    const purchaseId = details.purchase.id
    const items = details.items
      .map((item) => ({
        purchase_item_id: item.id,
        quantity: Number(receiptQuantities[item.id] ?? 0),
      }))
      .filter((item) => item.quantity > 0)

    if (!items.length) return setError('أدخل كمية استلام واحدة على الأقل.')
    for (const item of items) {
      const source = details.items.find((entry) => entry.id === item.purchase_item_id)
      const remaining = source
        ? Math.max(0, source.quantity - Number(source.received_quantity ?? 0))
        : 0
      if (!source || item.quantity > remaining) {
        return setError('كمية الاستلام لا يمكن أن تتجاوز الكمية المتبقية.')
      }
    }

    let attempt = receiptAttempts[purchaseId]
    if (!attempt) {
      attempt = { key: crypto.randomUUID(), items }
      saveReceiptAttempts({ ...receiptAttempts, [purchaseId]: attempt })
    }

    setBusy(true)
    setError('')
    try {
      await receivePurchase(storeId, purchaseId, attempt.items, attempt.key)
      const next = { ...receiptAttempts }
      delete next[purchaseId]
      saveReceiptAttempts(next)
      setMessage('تم تسجيل استلام الكميات بنجاح.')
      await openDetails(purchaseId)
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل استلام المشتريات.')
    } finally {
      setBusy(false)
    }
  }

  const pay = async (purchase: Purchase) => {
    if (busy) return
    let attempt = paymentAttempts[purchase.id]
    const amount = attempt?.amount ?? Number(paymentAmount)
    const method = attempt?.paymentMethod ?? paymentMethod
    const note = attempt?.notes ?? paymentNotes.trim()

    if (!Number.isFinite(amount) || amount <= 0) return setError('أدخل مبلغ دفعة صحيحًا أكبر من صفر.')
    const remaining = Math.max(0, purchase.total - purchase.amount_paid)
    if (!attempt && amount > remaining) return setError('قيمة الدفعة أكبر من المبلغ المتبقي على الفاتورة.')
    if (!['cash', 'card', 'transfer'].includes(method)) return setError('طريقة الدفع المحددة غير صحيحة.')

    if (!attempt) {
      attempt = { key: crypto.randomUUID(), amount, paymentMethod: method, notes: note }
      savePaymentAttempts({ ...paymentAttempts, [purchase.id]: attempt })
    }

    setBusy(true)
    setError('')
    try {
      const result = await recordSupplierPayment(
        storeId,
        purchase.id,
        attempt.amount,
        attempt.paymentMethod,
        attempt.notes,
        attempt.key
      )
      if (result && result.ok === false) throw new Error(result.message || 'تعذر تسجيل دفعة المورد.')
      const next = { ...paymentAttempts }
      delete next[purchase.id]
      savePaymentAttempts(next)
      setPaymentAmount('')
      setPaymentMethod('cash')
      setPaymentNotes('')
      setMessage('تم تسجيل دفعة المورد بنجاح.')
      if (details?.purchase.id === purchase.id) await openDetails(purchase.id)
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل دفعة المورد.')
    } finally {
      setBusy(false)
    }
  }

  const currentPurchase = details
    ? purchases.find((purchase) => purchase.id === details.purchase.id)
    : null

  const renderPaymentControls = (purchase: Purchase) => {
    const remaining = Math.max(0, purchase.total - purchase.amount_paid)
    if (remaining <= 0) {
      return <p className="text-sm font-semibold text-green-700">تم سداد قيمة الفاتورة بالكامل.</p>
    }
    const existing = paymentAttempts[purchase.id]
    return (
      <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="flex justify-between gap-2">
          <span className="text-sm text-slate-600">المبلغ المتبقي</span>
          <strong>{money(remaining)}</strong>
        </div>
        {existing && <p className="text-xs text-amber-700">توجد محاولة دفع سابقة؛ ستتم إعادة نفس العملية لمنع التكرار.</p>}
        <label className="block space-y-1">
          <span className="text-sm text-slate-700">مبلغ الدفعة</span>
          <input
            type="number"
            min="0.01"
            step="0.01"
            max={remaining}
            value={existing ? existing.amount : paymentAmount}
            disabled={busy || !!existing}
            onChange={(event) => setPaymentAmount(event.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-sm text-slate-700">طريقة الدفع</span>
          <select
            value={existing?.paymentMethod ?? paymentMethod}
            disabled={busy || !!existing}
            onChange={(event) => setPaymentMethod(event.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
          >
            <option value="cash">نقدي</option>
            <option value="card">بطاقة</option>
            <option value="transfer">تحويل بنكي</option>
          </select>
        </label>
        <label className="block space-y-1">
          <span className="text-sm text-slate-700">ملاحظات الدفعة</span>
          <input
            value={existing?.notes ?? paymentNotes}
            disabled={busy || !!existing}
            onChange={(event) => setPaymentNotes(event.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
            placeholder="اختياري"
          />
        </label>
        <button
          type="button"
          onClick={() => void pay(purchase)}
          disabled={busy}
          className="w-full rounded-lg bg-teal-700 px-4 py-2.5 font-bold text-white hover:bg-teal-800 disabled:opacity-50"
        >
          {busy ? 'جارٍ تسجيل الدفعة...' : existing ? 'إعادة محاولة تسجيل الدفعة' : 'تسجيل دفعة المورد'}
        </button>
      </div>
    )
  }

  return (
    <main dir="rtl" className="min-h-screen space-y-6 bg-slate-50 p-4 text-slate-800 md:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">مشتريات الموردين</h1>
          <p className="mt-1 text-sm text-slate-500">إدارة فواتير التوريد والاستلام ومدفوعات الموردين.</p>
        </div>
        <button type="button" onClick={() => router.refresh()} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-100">
          تحديث البيانات
        </button>
      </header>

      {(error || message) && (
        <div role="status" className={`rounded-xl border p-3 text-sm ${error ? 'border-red-200 bg-red-50 text-red-700' : 'border-green-200 bg-green-50 text-green-700'}`}>
          {error || message}
        </div>
      )}

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-sm text-slate-500">إجمالي المشتريات</p>
          <p className="mt-2 text-xl font-extrabold">{money(purchasesTotal)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-sm text-slate-500">إجمالي المدفوع</p>
          <p className="mt-2 text-xl font-extrabold text-green-700">{money(paidTotal)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-sm text-slate-500">إجمالي المتبقي</p>
          <p className="mt-2 text-xl font-extrabold text-amber-700">{money(remainingTotal)}</p>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:p-6">
        <div className="mb-5">
          <h2 className="text-lg font-extrabold">إنشاء فاتورة مشتريات</h2>
          <p className="mt-1 text-sm text-slate-500">اختر المورد لعرض الأصناف المرتبطة به وتكلفة التوريد الخاصة به.</p>
        </div>

        <form onSubmit={submit} className="space-y-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-sm font-semibold">الفرع</span>
              <select value={branchId} onChange={(event) => setBranchId(event.target.value)} disabled={loading || !!purchaseAttempt} required className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5">
                <option value="">اختر الفرع</option>
                {catalog.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-semibold">المورد</span>
              <select value={supplierId} onChange={(event) => changeSupplier(event.target.value)} disabled={loading || !!purchaseAttempt} required className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5">
                <option value="">اختر المورد</option>
                {catalog.suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
              </select>
            </label>
          </div>

          {!supplierId ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600">اختر المورد أولاً لعرض المنتجات المرتبطة به.</div>
          ) : supplierVariants.length === 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">لا توجد منتجات مرتبطة بهذا المورد. اربط المنتجات به من قسم المنتجات ثم الموردين.</div>
          ) : (
            <div className="rounded-xl border border-teal-100 bg-teal-50 p-3 text-sm text-teal-800">
              الأصناف المتاحة لهذا المورد: {supplierVariants.length}
              <p className="mt-1 text-xs">تُحمّل تكلفة الوحدة من سجل المورد، ويمكن تعديلها لتسجيل تكلفة الفاتورة الفعلية.</p>
            </div>
          )}

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold">أصناف الفاتورة</h3>
              <button type="button" onClick={addLine} disabled={loading || !!purchaseAttempt || !supplierVariants.length} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-40">+ إضافة صنف</button>
            </div>

            {lines.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">لا توجد أصناف مضافة بعد. اختر المورد ثم اضغط إضافة صنف.</div>
            ) : (
              <div className="space-y-3">
                {lines.map((line, index) => {
                  const selected = supplierVariants.find((variant) => variant.id === line.variant_id)
                  return (
                    <div key={`${line.variant_id}-${index}`} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <div className="mb-3 flex items-center justify-between">
                        <span className="font-semibold">الصنف {index + 1}</span>
                        <button type="button" onClick={() => setLines((current) => current.filter((_, i) => i !== index))} disabled={loading || !!purchaseAttempt} className="rounded-lg px-3 py-1.5 text-sm text-red-600 hover:bg-red-50">حذف</button>
                      </div>
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        <label className="block space-y-1 md:col-span-2">
                          <span className="text-sm text-slate-600">المنتج والمتغير</span>
                          <select value={line.variant_id} onChange={(event) => {
                            const variantId = event.target.value
                            const cost = supplierCostMap.get(`${variantId}:${supplierId}`) ?? 0
                            setLines((current) => current.map((entry, i) => i === index ? { ...entry, variant_id: variantId, unit_cost: cost } : entry))
                          }} disabled={loading || !!purchaseAttempt} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                            {supplierVariants.map((variant) => (
                              <option key={variant.id} value={variant.id}>
                                {variant.productName} — {[variant.size, variant.color, variant.sku].filter(Boolean).join(' / ') || 'متغير بدون وصف'}
                              </option>
                            ))}
                          </select>
                        </label>
                        {selected?.sku && <p className="text-xs text-slate-500 md:col-span-2">رمز الصنف: {selected.sku}</p>}
                        <label className="block space-y-1">
                          <span className="text-sm text-slate-600">الكمية</span>
                          <input type="number" min="0.001" step="0.001" value={line.quantity} disabled={loading || !!purchaseAttempt} onChange={(event) => updateLine(index, 'quantity', event.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2" />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-sm text-slate-600">تكلفة الوحدة (ج.م)</span>
                          <input type="number" min="0" step="0.01" value={line.unit_cost} disabled={loading || !!purchaseAttempt} onChange={(event) => updateLine(index, 'unit_cost', event.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2" />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-sm text-slate-600">الخصم (ج.م)</span>
                          <input type="number" min="0" step="0.01" value={line.discount} disabled={loading || !!purchaseAttempt} onChange={(event) => updateLine(index, 'discount', event.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2" />
                        </label>
                        <div className="flex items-center justify-between rounded-lg bg-white p-3 md:col-span-2">
                          <span className="text-sm text-slate-600">إجمالي الصنف</span>
                          <strong>{money(Math.max(0, line.quantity * line.unit_cost - line.discount))}</strong>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <label className="block space-y-1">
            <span className="text-sm font-semibold">ملاحظات الفاتورة</span>
            <textarea value={notes} onChange={(event) => setNotes(event.target.value)} disabled={loading || !!purchaseAttempt} rows={3} className="w-full rounded-lg border border-slate-300 px-3 py-2" placeholder="ملاحظات اختيارية..." />
          </label>

          <div className="flex items-center justify-between rounded-xl border border-teal-100 bg-teal-50 p-4">
            <span className="font-bold text-teal-900">إجمالي الفاتورة</span>
            <strong className="text-xl text-teal-900">{money(total)}</strong>
          </div>

          {purchaseAttempt && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">توجد محاولة سابقة لم يتم تأكيد نتيجتها. ستتم إعادة نفس البيانات لمنع تكرار الفاتورة.</p>}
          <button type="submit" disabled={loading || (!purchaseAttempt && !lines.length)} className="w-full rounded-xl bg-teal-700 px-5 py-3 font-bold text-white hover:bg-teal-800 disabled:opacity-50">
            {loading ? 'جارٍ حفظ الفاتورة...' : purchaseAttempt ? 'إعادة محاولة إنشاء الفاتورة' : 'حفظ فاتورة المشتريات'}
          </button>
        </form>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold">فواتير المشتريات</h2>
            <p className="mt-1 text-sm text-slate-500">متابعة الفواتير والمدفوعات وحالة الاستلام.</p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-semibold">{filteredPurchases.length} فاتورة</span>
        </div>

        <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-[1fr_220px]">
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="ابحث برقم الفاتورة أو اسم المورد..." className="w-full rounded-lg border border-slate-300 px-3 py-2.5" />
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5">
            <option value="all">كل الحالات</option>
            <option value="pending">بانتظار الاستلام</option>
            <option value="partially_received">استلام جزئي</option>
            <option value="received">تم الاستلام بالكامل</option>
            <option value="paid">مدفوعة</option>
            <option value="cancelled">ملغاة</option>
          </select>
        </div>

        <div className="hidden overflow-x-auto rounded-xl border border-slate-200 md:block">
          <table className="w-full min-w-[850px] text-right text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3">رقم الفاتورة</th>
                <th className="px-4 py-3">المورد</th>
                <th className="px-4 py-3">التاريخ</th>
                <th className="px-4 py-3">الإجمالي</th>
                <th className="px-4 py-3">المدفوع</th>
                <th className="px-4 py-3">المتبقي</th>
                <th className="px-4 py-3">الحالة</th>
                <th className="px-4 py-3">الإجراءات</th>
              </tr>
            </thead>
            <tbody>
              {filteredPurchases.map((purchase) => {
                const remaining = Math.max(0, purchase.total - purchase.amount_paid)
                return (
                  <tr key={purchase.id} className="border-t border-slate-100">
                    <td className="break-all px-4 py-3 font-semibold">{purchase.id}</td>
                    <td className="px-4 py-3">{getSupplierName(purchase)}</td>
                    <td className="px-4 py-3">{purchase.created_at ? new Date(purchase.created_at).toLocaleDateString('ar-EG') : '—'}</td>
                    <td className="px-4 py-3 font-bold">{money(purchase.total)}</td>
                    <td className="px-4 py-3 font-semibold text-teal-700">{money(purchase.amount_paid)}</td>
                    <td className="px-4 py-3 font-semibold text-amber-700">{money(remaining)}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${statusClasses[purchase.status] ?? statusClasses.pending}`}>
                        {statusLabels[purchase.status] ?? purchase.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <button type="button" onClick={() => void openDetails(purchase.id)} className="rounded-lg border border-teal-700 px-3 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-50">التفاصيل والاستلام</button>
                    </td>
                  </tr>
                )
              })}
              {filteredPurchases.length === 0 && <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-500">لا توجد فواتير مطابقة للبحث أو الفلتر المحدد.</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="space-y-3 md:hidden">
          {filteredPurchases.map((purchase) => (
            <article key={purchase.id} className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-slate-500">رقم الفاتورة</p>
                  <p className="mt-1 break-all text-sm font-extrabold">{purchase.id}</p>
                </div>
                <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${statusClasses[purchase.status] ?? statusClasses.pending}`}>
                  {statusLabels[purchase.status] ?? purchase.status}
                </span>
              </div>
              <p className="mt-3 text-sm text-slate-600">المورد: <strong className="text-slate-900">{getSupplierName(purchase)}</strong></p>
              <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div><p className="text-slate-500">الإجمالي</p><strong>{money(purchase.total)}</strong></div>
                <div><p className="text-slate-500">التاريخ</p><strong>{purchase.created_at ? new Date(purchase.created_at).toLocaleDateString('ar-EG') : '—'}</strong></div>
                <div><p className="text-slate-500">المدفوع</p><strong className="text-teal-700">{money(purchase.amount_paid)}</strong></div>
                <div><p className="text-slate-500">المتبقي</p><strong className="text-amber-700">{money(Math.max(0, purchase.total - purchase.amount_paid))}</strong></div>
              </div>
              <button type="button" onClick={() => void openDetails(purchase.id)} className="mt-4 w-full rounded-lg border border-teal-700 px-3 py-2 text-sm font-semibold text-teal-800">التفاصيل والاستلام</button>
            </article>
          ))}
          {filteredPurchases.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">لا توجد فواتير مطابقة للبحث أو الفلتر المحدد.</p>}
        </div>
      </section>

      {(detailsLoading || details) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-6" onClick={(event) => {
          if (event.target === event.currentTarget && !busy) setDetails(null)
        }}>
          <section className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-white px-4 py-4 sm:px-6">
              <div>
                <h2 className="text-lg font-extrabold">تفاصيل فاتورة الشراء</h2>
                <p className="mt-1 text-xs text-slate-500">مراجعة الأصناف والاستلام والمدفوعات</p>
              </div>
              <button type="button" onClick={() => !busy && setDetails(null)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold">إغلاق</button>
            </div>

            {detailsLoading && <p className="p-10 text-center text-slate-500">جارٍ تحميل تفاصيل الفاتورة...</p>}
            {details && (
              <div className="space-y-5 p-4 sm:p-6">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">المورد</p><strong className="mt-2 block">{details.purchase.supplier?.name || (currentPurchase ? getSupplierName(currentPurchase) : '—')}</strong></div>
                  <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">رقم الفاتورة</p><strong className="mt-2 block break-all">{details.purchase.id}</strong></div>
                  <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">حالة الفاتورة</p><strong className="mt-2 block">{statusLabels[details.purchase.status] ?? details.purchase.status}</strong></div>
                </div>

                {details.purchase.branch && <div className="rounded-xl bg-slate-50 p-4 text-sm">الفرع: <strong>{details.purchase.branch.name}</strong></div>}

                <div>
                  <h3 className="mb-3 font-extrabold">أصناف الفاتورة</h3>
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full min-w-[600px] text-right text-sm">
                      <thead className="bg-slate-50"><tr><th className="p-3">الصنف</th><th className="p-3">الكمية</th><th className="p-3">المستلم</th><th className="p-3">تكلفة الوحدة</th><th className="p-3">الإجمالي</th></tr></thead>
                      <tbody>
                        {details.items.map((item) => (
                          <tr key={item.id} className="border-t">
                            <td className="p-3">{item.product_name || item.variant_name || item.variant?.sku || '—'}</td>
                            <td className="p-3">{item.quantity}</td>
                            <td className="p-3 font-semibold text-teal-700">{item.received_quantity ?? 0}</td>
                            <td className="p-3">{money(item.unit_cost)}</td>
                            <td className="p-3 font-bold">{money(item.quantity * item.unit_cost - Number(item.discount ?? 0))}</td>
                          </tr>
                        ))}
                        {details.items.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-slate-500">لا توجد أصناف مسجلة في هذه الفاتورة.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </div>

                {details.items.some((item) => item.quantity > Number(item.received_quantity ?? 0)) && (
                  <div className="rounded-xl border border-teal-100 bg-teal-50/50 p-4">
                    <h3 className="mb-2 font-extrabold">تسجيل استلام الأصناف</h3>
                    <p className="mb-4 text-sm text-slate-600">أدخل الكمية التي تم استلامها. يمكنك تسجيل الاستلام على مراحل.</p>
                    <div className="space-y-3">
                      {details.items.map((item) => {
                        const remaining = Math.max(0, item.quantity - Number(item.received_quantity ?? 0))
                        if (remaining <= 0) return null
                        return (
                          <label key={item.id} className="grid grid-cols-1 items-center gap-3 rounded-xl border bg-white p-3 sm:grid-cols-[1fr_130px]">
                            <span className="text-sm font-semibold">{item.product_name || item.variant_name || item.variant?.sku || 'الصنف'} <span className="block text-xs font-normal text-slate-500">المتبقي للاستلام: {remaining}</span></span>
                            <input type="number" min="0" max={remaining} step="0.001" value={receiptQuantities[item.id] ?? 0} onChange={(event) => setReceiptQuantities((current) => ({ ...current, [item.id]: Number(event.target.value) }))} disabled={busy || !!receiptAttempts[details.purchase.id]} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                          </label>
                        )
                      })}
                    </div>
                    {receiptAttempts[details.purchase.id] && <p className="mt-3 text-xs text-amber-700">توجد محاولة استلام سابقة؛ ستتم إعادة نفس العملية.</p>}
                    <button type="button" onClick={() => void receive()} disabled={busy} className="mt-4 w-full rounded-lg bg-teal-700 px-4 py-3 font-bold text-white disabled:opacity-50">
                      {busy ? 'جارٍ تسجيل الاستلام...' : 'تسجيل استلام الكميات'}
                    </button>
                  </div>
                )}

                <div className="rounded-xl border p-4">
                  <h3 className="mb-3 font-extrabold">ملخص الحساب</h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div><p className="text-xs text-slate-500">إجمالي الفاتورة</p><strong>{money(details.purchase.total_amount)}</strong></div>
                    <div><p className="text-xs text-slate-500">إجمالي المدفوع</p><strong className="text-teal-700">{money(details.purchase.paid_amount)}</strong></div>
                    <div><p className="text-xs text-slate-500">المبلغ المتبقي</p><strong className="text-amber-700">{money(details.purchase.remaining_amount)}</strong></div>
                  </div>
                </div>

                <div>
                  <h3 className="mb-3 font-extrabold">سجل الدفعات</h3>
                  {details.payments.length ? (
                    <div className="space-y-2">
                      {details.payments.map((payment) => (
                        <div key={payment.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
                          <div><strong>{paymentLabels[payment.payment_method] ?? payment.payment_method}</strong><p className="mt-1 text-xs text-slate-500">{payment.created_at ? new Date(payment.created_at).toLocaleString('ar-EG') : '—'}</p></div>
                          <strong className="text-teal-700">{money(payment.amount)}</strong>
                        </div>
                      ))}
                    </div>
                  ) : <p className="rounded-xl bg-slate-50 p-5 text-center text-sm text-slate-500">لا توجد دفعات مسجلة لهذه الفاتورة.</p>}
                </div>

                {details.purchase.notes && <div className="rounded-xl bg-slate-50 p-4"><h3 className="mb-2 font-bold">ملاحظات الفاتورة</h3><p className="whitespace-pre-wrap text-sm leading-7">{details.purchase.notes}</p></div>}
                {currentPurchase && renderPaymentControls(currentPurchase)}
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  )
}
