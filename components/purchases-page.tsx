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

type PaymentAttempt = {
  key: string
  amount: number
  paymentMethod?: string
}

type PurchaseAttempt = {
  key: string
  input: PurchaseInput
  total: number
}

type ReceiptItem = {
  purchase_item_id: string
  quantity: number
}

type ReceiptAttempt = {
  key: string
  items: ReceiptItem[]
}

type PurchaseDetailItem = {
  id: string
  quantity: number
  received_quantity?: number
  unit_cost: number
  discount?: number
  product_name?: string | null
  variant_name?: string | null
  product_variant_id?: string
  variant?: {
    id?: string
    sku?: string | null
    barcode?: string | null
    size?: string | null
    color?: string | null
    product_name?: string | null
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
    supplier?: {
      id: string
      name: string
      phone?: string | null
    } | null
    branch?: {
      id: string
      name: string
    } | null
  }
  items: PurchaseDetailItem[]
  payments: Array<{
    id: string
    amount: number
    payment_method: string
    notes?: string | null
    created_at: string
  }>
}

const PURCHASE_ATTEMPT_STORAGE_KEY = (storeId: string) =>
  `dokkan:purchase-attempt:${storeId}`

const PAYMENT_ATTEMPTS_STORAGE_KEY = (storeId: string) =>
  `dokkan:supplier-payment-attempts:${storeId}`

const RECEIPT_ATTEMPTS_STORAGE_KEY = (storeId: string) =>
  `dokkan:purchase-receipt-attempts:${storeId}`

function money(value: number) {
  return `${Number(value || 0).toLocaleString('ar-EG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ج.م`
}

function paymentMethodLabel(method: string) {
  const labels: Record<string, string> = {
    cash: 'نقدي',
    card: 'بطاقة',
    transfer: 'تحويل بنكي',
  }

  return labels[method] || method
}

function purchaseStatus(status: string) {
  const labels: Record<string, string> = {
    pending: 'بانتظار الاستلام',
    paid: 'مدفوعة',
    received: 'تم الاستلام بالكامل',
    partially_received: 'استلام جزئي',
    cancelled: 'ملغاة',
  }

  return labels[status] || status
}

function statusStyle(status: string) {
  if (status === 'received') {
    return 'bg-green-50 text-green-700'
  }

  if (status === 'paid') {
    return 'bg-blue-50 text-blue-700'
  }

  if (status === 'cancelled') {
    return 'bg-red-50 text-red-700'
  }

  if (status === 'partially_received') {
    return 'bg-amber-50 text-amber-700'
  }

  return 'bg-orange-50 text-orange-700'
}

function normalizePurchase(row: any): Purchase {
  return {
    ...row,
    id: String(row.id),
    total: Number(row.total ?? row.total_amount ?? 0),
    amount_paid: Number(
      row.amount_paid ?? row.paid_amount ?? 0
    ),
    supplier_id: row.supplier_id ?? row.supplier?.id ?? null,
  }
}

function isValidPurchaseAttempt(
  value: unknown
): value is PurchaseAttempt {
  if (!value || typeof value !== 'object') return false

  const attempt = value as Partial<PurchaseAttempt>
  const input = attempt.input

  return (
    typeof attempt.key === 'string' &&
    attempt.key.length >= 8 &&
    typeof attempt.total === 'number' &&
    Number.isFinite(attempt.total) &&
    !!input &&
    typeof input === 'object' &&
    typeof input.branchId === 'string' &&
    typeof input.supplierId === 'string' &&
    input.supplierId.trim().length > 0 &&
    typeof input.notes === 'string' &&
    Array.isArray(input.items) &&
    input.items.length > 0 &&
    input.items.every(
      (line) =>
        !!line &&
        typeof line.variant_id === 'string' &&
        typeof line.quantity === 'number' &&
        Number.isFinite(line.quantity) &&
        line.quantity > 0 &&
        typeof line.unit_cost === 'number' &&
        Number.isFinite(line.unit_cost) &&
        line.unit_cost >= 0 &&
        typeof line.discount === 'number' &&
        Number.isFinite(line.discount) &&
        line.discount >= 0
    )
  )
}

function isValidPaymentAttempts(
  value: unknown
): value is Record<string, PaymentAttempt> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    return false
  }

  return Object.entries(value).every(([purchaseId, attempt]) => {
    if (!purchaseId || !attempt || typeof attempt !== 'object') {
      return false
    }

    const candidate = attempt as Partial<PaymentAttempt>

    return (
      typeof candidate.key === 'string' &&
      candidate.key.length >= 8 &&
      typeof candidate.amount === 'number' &&
      Number.isFinite(candidate.amount) &&
      candidate.amount > 0 &&
      (candidate.paymentMethod === undefined ||
        ['cash', 'card', 'transfer'].includes(
          candidate.paymentMethod
        ))
    )
  })
}

function isValidReceiptAttempts(
  value: unknown
): value is Record<string, ReceiptAttempt> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    return false
  }

  return Object.entries(value).every(([purchaseId, attempt]) => {
    if (!purchaseId || !attempt || typeof attempt !== 'object') {
      return false
    }

    const candidate = attempt as Partial<ReceiptAttempt>

    return (
      typeof candidate.key === 'string' &&
      candidate.key.length >= 8 &&
      Array.isArray(candidate.items) &&
      candidate.items.length > 0 &&
      candidate.items.every(
        (item) =>
          !!item &&
          typeof item.purchase_item_id === 'string' &&
          typeof item.quantity === 'number' &&
          Number.isFinite(item.quantity) &&
          item.quantity > 0
      )
    )
  })
}          typeof item.quantity === 'number' &&
          Number.isFinite(item.quantity) &&
          item.quantity > 0
      )
    )
  })
}

function normalizePurchaseDetails(value: any): PurchaseDetails {
  const purchase = value?.purchase ?? value

  const items = Array.isArray(value?.items)
    ? value.items
    : Array.isArray(purchase?.items)
      ? purchase.items
      : []

  const payments = Array.isArray(value?.payments)
    ? value.payments
    : Array.isArray(purchase?.payments)
      ? purchase.payments
      : []

  return {
    purchase: {
      id: String(purchase?.id ?? ''),
      status: String(purchase?.status ?? 'pending'),
      total_amount: Number(
        purchase?.total_amount ?? purchase?.total ?? 0
      ),
      paid_amount: Number(
        purchase?.paid_amount ?? purchase?.amount_paid ?? 0
      ),
      remaining_amount: Number(
        purchase?.remaining_amount ??
          Math.max(
            0,
            Number(purchase?.total_amount ?? purchase?.total ?? 0) -
              Number(purchase?.paid_amount ?? purchase?.amount_paid ?? 0)
          )
      ),
      notes: purchase?.notes ?? null,
      created_at: purchase?.created_at ?? '',
      supplier: purchase?.supplier ?? null,
      branch: purchase?.branch ?? null,
    },
    items: items.map((item: any) => ({
      ...item,
      id: String(item.id),
      quantity: Number(item.quantity ?? 0),
      received_quantity: Number(item.received_quantity ?? 0),
      unit_cost: Number(item.unit_cost ?? 0),
      discount: Number(item.discount ?? 0),
      product_name:
        item.product_name ??
        item.variant?.product_name ??
        null,
      variant_name:
        item.variant_name ??
        [
          item.variant?.sku,
          item.variant?.size,
          item.variant?.color,
        ]
          .filter(Boolean)
          .join(' / ') ??
        null,
    })),
    payments: payments.map((payment: any) => ({
      ...payment,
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

  const variants = useMemo(
    () =>
      catalog.products.flatMap((product) =>
        product.dokkan_product_variants.map((variant) => ({
          ...variant,
          productName: product.name,
        }))
      ),
    [catalog.products]
  )

  const supplierCostMap = useMemo(() => {
    const map = new Map<string, number>()

    for (const item of catalog.variantSuppliers ?? []) {
      const cost = Number(item.unit_cost)

      if (Number.isFinite(cost) && cost >= 0) {
        map.set(
          `${item.product_variant_id}:${item.supplier_id}`,
          cost
        )
      }
    }

    return map
  }, [catalog.variantSuppliers])

  const firstVariant = variants[0]

  const getVariantCostForSupplier = (
    variantId: string,
    selectedSupplierId: string
  ) =>
    supplierCostMap.get(
      `${variantId}:${selectedSupplierId}`
    ) ??
    Number(
      variants.find((variant) => variant.id === variantId)?.cost ?? 0
    )

  const [purchases, setPurchases] = useState<Purchase[]>(
    initialPurchases.map(normalizePurchase)
  )

  const [purchaseSearch, setPurchaseSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [branchId, setBranchId] = useState(
    catalog.branches[0]?.id ?? ''
  )
  const [supplierId, setSupplierId] = useState('')
  const [notes, setNotes] = useState('')

  const [lines, setLines] = useState<Line[]>(
    firstVariant
      ? [
          {
            variant_id: firstVariant.id,
            quantity: 1,
            unit_cost: Number(firstVariant.cost ?? 0),
            discount: 0,
          },
        ]
      : []
  )

  const [paymentAmounts, setPaymentAmounts] = useState<
    Record<string, string>
  >({})
  const [paymentMethods, setPaymentMethods] = useState<
    Record<string, string>
  >({})
  const [paymentAttempts, setPaymentAttempts] = useState<
    Record<string, PaymentAttempt>
  >({})
  const [receiptAttempts, setReceiptAttempts] = useState<
    Record<string, ReceiptAttempt>
  >({})
  const [receiptQuantities, setReceiptQuantities] = useState<
    Record<string, string>
  >({})

  const [purchaseAttempt, setPurchaseAttempt] =
    useState<PurchaseAttempt | null>(null)

  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [details, setDetails] =
    useState<PurchaseDetails | null>(null)
  const [detailsLoading, setDetailsLoading] = useState(false)
  const [detailsError, setDetailsError] = useState('')

  const filteredPurchases = useMemo(() => {
    const query = purchaseSearch.trim().toLocaleLowerCase()

    return purchases.filter((purchase) => {
      const supplierName =
        purchase.supplier?.name ||
        catalog.suppliers.find(
          (supplier) => supplier.id === purchase.supplier_id
        )?.name ||
        ''

      const matchesSearch =
        !query ||
        supplierName.toLocaleLowerCase().includes(query) ||
        purchase.id.toLocaleLowerCase().includes(query)

      const matchesStatus =
        statusFilter === 'all' ||
        purchase.status === statusFilter

      return matchesSearch && matchesStatus
    })
  }, [
    purchases,
    purchaseSearch,
    statusFilter,
    catalog.suppliers,
  ])

  useEffect(() => {
    setPurchases(initialPurchases.map(normalizePurchase))
  }, [initialPurchases])

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(
        PURCHASE_ATTEMPT_STORAGE_KEY(storeId)
      )

      if (!saved) return

      const parsed: unknown = JSON.parse(saved)

      if (isValidPurchaseAttempt(parsed)) {
        setPurchaseAttempt(parsed)
        setMessage(
          'تم استعادة محاولة فاتورة شراء غير مؤكدة. أعد المحاولة بنفس البيانات.'
        )
      } else {
        sessionStorage.removeItem(
          PURCHASE_ATTEMPT_STORAGE_KEY(storeId)
        )
      }
    } catch {
      try {
        sessionStorage.removeItem(
          PURCHASE_ATTEMPT_STORAGE_KEY(storeId)
        )
      } catch {
        // تجاهل تعذر الوصول إلى التخزين.
      }
    }
  }, [storeId])

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(
        PAYMENT_ATTEMPTS_STORAGE_KEY(storeId)
      )

      if (!saved) return

      const parsed: unknown = JSON.parse(saved)

      if (isValidPaymentAttempts(parsed)) {
        setPaymentAttempts(parsed)

        if (Object.keys(parsed).length > 0) {
          setMessage(
            'تم استعادة محاولة دفع مورد غير مؤكدة. أعد المحاولة بنفس المبلغ.'
          )
        }
      } else {
        sessionStorage.removeItem(
          PAYMENT_ATTEMPTS_STORAGE_KEY(storeId)
        )
      }
    } catch {
      try {
        sessionStorage.removeItem(
          PAYMENT_ATTEMPTS_STORAGE_KEY(storeId)
        )
      } catch {
        // تجاهل تعذر الوصول إلى التخزين.
      }
    }
  }, [storeId])

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(
        RECEIPT_ATTEMPTS_STORAGE_KEY(storeId)
      )

      if (!saved) return

      const parsed: unknown = JSON.parse(saved)

      if (isValidReceiptAttempts(parsed)) {
        setReceiptAttempts(parsed)

        if (Object.keys(parsed).length > 0) {
          setMessage(
            'توجد محاولة استلام غير مؤكدة. افتح الفاتورة وأعد المحاولة بنفس الكميات.'
          )
        }
      } else {
        sessionStorage.removeItem(
          RECEIPT_ATTEMPTS_STORAGE_KEY(storeId)
        )
      }
    } catch {
      try {        sessionStorage.removeItem(
          RECEIPT_ATTEMPTS_STORAGE_KEY(storeId)
        )
      } catch {
        // تجاهل تعذر الوصول إلى التخزين.
      }
    }
  }, [storeId])

  const total = useMemo(
    () =>
      lines.reduce(
        (sum, line) =>
          sum +
          line.quantity * line.unit_cost -
          line.discount,
        0
      ),
    [lines]
  )

  const purchasesTotal = purchases.reduce(
    (sum, purchase) => sum + Number(purchase.total || 0),
    0
  )

  const purchasesPaid = purchases.reduce(
    (sum, purchase) =>
      sum + Number(purchase.amount_paid || 0),
    0
  )

  const purchasesRemaining = purchases.reduce(
    (sum, purchase) =>
      sum +
      Math.max(
        0,
        Number(purchase.total || 0) -
          Number(purchase.amount_paid || 0)
      ),
    0
  )

  const purchaseFormLocked =
    busy || Boolean(purchaseAttempt)

  const updateLine = (
    index: number,
    patch: Partial<Line>
  ) => {
    if (purchaseFormLocked) return

    setLines((current) =>
      current.map((line, lineIndex) =>
        lineIndex === index
          ? { ...line, ...patch }
          : line
      )
    )
  }

  const changeSupplier = (nextSupplierId: string) => {
    if (purchaseFormLocked) return

    setSupplierId(nextSupplierId)

    setLines((current) =>
      current.map((line) => ({
        ...line,
        unit_cost: nextSupplierId
          ? getVariantCostForSupplier(
              line.variant_id,
              nextSupplierId
            )
          : Number(
              variants.find(
                (variant) => variant.id === line.variant_id
              )?.cost ?? 0
            ),
      }))
    )

    setMessage('')
  }

  const addLine = () => {
    if (!firstVariant || purchaseFormLocked) return

    setLines((current) => [
      ...current,
      {
        variant_id: firstVariant.id,
        quantity: 1,
        unit_cost: supplierId
          ? getVariantCostForSupplier(
              firstVariant.id,
              supplierId
            )
          : Number(firstVariant.cost ?? 0),
        discount: 0,
      },
    ])

    setMessage('')
  }

  const removeLine = (index: number) => {
    if (purchaseFormLocked || lines.length <= 1) return

    setLines((current) =>
      current.filter((_, lineIndex) => lineIndex !== index)
    )

    setMessage('')
  }

  const changeVariant = (
    index: number,
    variantId: string
  ) => {
    const variant = variants.find(
      (item) => item.id === variantId
    )

    if (!variant) return

    updateLine(index, {
      variant_id: variant.id,
      unit_cost: supplierId
        ? getVariantCostForSupplier(variant.id, supplierId)
        : Number(variant.cost ?? 0),
    })
  }

  const getSupplierName = (purchase: Purchase) =>
    purchase.supplier?.name ||
    catalog.suppliers.find(
      (supplier) => supplier.id === purchase.supplier_id
    )?.name ||
    'بدون مورد'

  const saveReceiptAttempts = (
    nextAttempts: Record<string, ReceiptAttempt>
  ) => {
    try {
      if (Object.keys(nextAttempts).length > 0) {
        sessionStorage.setItem(
          RECEIPT_ATTEMPTS_STORAGE_KEY(storeId),
          JSON.stringify(nextAttempts)
        )
      } else {
        sessionStorage.removeItem(
          RECEIPT_ATTEMPTS_STORAGE_KEY(storeId)
        )
      }

      setReceiptAttempts(nextAttempts)
      return true
    } catch {
      setMessage(
        'تعذر حفظ محاولة الاستلام في المتصفح. لم يتم إرسال الاستلام.'
      )
      return false
    }
  }

  const savePaymentAttempts = (
    nextAttempts: Record<string, PaymentAttempt>
  ) => {
    try {
      if (Object.keys(nextAttempts).length > 0) {
        sessionStorage.setItem(
          PAYMENT_ATTEMPTS_STORAGE_KEY(storeId),
          JSON.stringify(nextAttempts)
        )
      } else {
        sessionStorage.removeItem(
          PAYMENT_ATTEMPTS_STORAGE_KEY(storeId)
        )
      }

      setPaymentAttempts(nextAttempts)
      return true
    } catch {
      setMessage(
        'تعذر حفظ محاولة دفع المورد. لم يتم إرسال الدفعة.'
      )
      return false
    }
  }

  const openDetails = async (id: string) => {
    setDetails(null)
    setDetailsError('')
    setDetailsLoading(true)

    try {
      const result = await getPurchaseDetailsAction(id)
      const normalized = normalizePurchaseDetails(result)

      if (!normalized.purchase.id) {
        throw new Error('بيانات الفاتورة غير مكتملة.')
      }

      setDetails(normalized)

      const attempt = receiptAttempts[id]

      if (attempt) {
        const restored: Record<string, string> = {}

        for (const item of attempt.items) {
          restored[item.purchase_item_id] = String(
            item.quantity
          )
        }

        setReceiptQuantities(restored)
      } else {
        const initial: Record<string, string> = {}

        for (const item of normalized.items) {
          initial[item.id] = ''
        }

        setReceiptQuantities(initial)
      }

      setPurchases((current) =>
        current.map((purchase) =>
          purchase.id === id
            ? {
                ...purchase,
                status: normalized.purchase.status,
                total: normalized.purchase.total_amount,
                amount_paid: normalized.purchase.paid_amount,
              }
            : purchase
        )
      )
    } catch (error) {
      setDetailsError(
        error instanceof Error
          ? error.message
          : 'تعذر تحميل تفاصيل الفاتورة.'
      )
    } finally {
      setDetailsLoading(false)
    }
  }

  const closeDetails = () => {
    setDetails(null)
    setDetailsError('')
    setDetailsLoading(false)
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (busy) return

    let attempt = purchaseAttempt

    if (!attempt) {
      if (!supplierId) {
        setMessage('اختر المورد أولاً.')
        return
      }

      if (!branchId) {
        setMessage('اختر الفرع أولاً.')
        return
      }

      if (!lines.length) {
        setMessage('أضف صنفاً واحداً على الأقل.')
        return
      }

      const invalidLine = lines.some(
        (line) =>
          !line.variant_id ||
          !Number.isFinite(line.quantity) ||
          line.quantity <= 0 ||
          !Number.isFinite(line.unit_cost) ||
          line.unit_cost < 0 ||
          !Number.isFinite(line.discount) ||
          line.discount < 0 ||
          line.discount >
            line.quantity * line.unit_cost
      )

      if (
        invalidLine ||
        !Number.isFinite(total) ||
        total < 0
      ) {
        setMessage('راجع الكميات والتكاليف والخصومات.')
        return
      }      const input: PurchaseInput = {
        branchId,
        supplierId,
        notes,
        items: lines.map((line) => ({ ...line })),
      }

      attempt = {
        key: crypto.randomUUID(),
        input,
        total,
      }

      try {
        sessionStorage.setItem(
          PURCHASE_ATTEMPT_STORAGE_KEY(storeId),
          JSON.stringify(attempt)
        )
      } catch {
        setMessage(
          'تعذر حفظ محاولة الفاتورة في المتصفح. لم يتم إرسال الطلب.'
        )
        return
      }

      setPurchaseAttempt(attempt)
    }

    setBusy(true)
    setMessage('')

    try {
      const id = await createPurchase(
        storeId,
        attempt.input,
        attempt.key
      )

      setPurchases((current) => {
        if (current.some((item) => item.id === id)) {
          return current
        }

        return [
          {
            id,
            status: 'pending',
            total: attempt.total,
            amount_paid: 0,
            notes: attempt.input.notes || null,
            created_at: new Date().toISOString(),
            supplier_id: attempt.input.supplierId,
            supplier: {
              id: attempt.input.supplierId,
              name:
                catalog.suppliers.find(
                  (item) =>
                    item.id === attempt.input.supplierId
                )?.name || 'مورد',
            },
          },
          ...current,
        ]
      })

      setPurchaseAttempt(null)

      try {
        sessionStorage.removeItem(
          PURCHASE_ATTEMPT_STORAGE_KEY(storeId)
        )
      } catch {
        // لا نغير مفتاح المحاولة بعد نجاح العملية.
      }

      setMessage('تم إنشاء فاتورة الشراء بنجاح.')

      setLines(
        firstVariant
          ? [
              {
                variant_id: firstVariant.id,
                quantity: 1,
                unit_cost: Number(firstVariant.cost ?? 0),
                discount: 0,
              },
            ]
          : []
      )

      setSupplierId('')
      setNotes('')
      router.refresh()
    } catch (error) {
      setMessage(
        error instanceof Error
          ? `${error.message} يمكنك إعادة المحاولة بنفس البيانات.`
          : 'تعذر تأكيد إنشاء الفاتورة. أعد المحاولة بنفس البيانات.'
      )
    } finally {
      setBusy(false)
    }
  }

  const receive = async () => {
    if (busy || !details) return

    const purchaseId = details.purchase.id
    const existingAttempt = receiptAttempts[purchaseId]

    let attempt = existingAttempt

    if (!attempt) {
      const selectedItems: ReceiptItem[] = []

      for (const item of details.items) {
        const rawQuantity = receiptQuantities[item.id]

        if (
          rawQuantity === undefined ||
          rawQuantity.trim() === ''
        ) {
          continue
        }

        const quantity = Number(rawQuantity)

        const remaining =
          Number(item.quantity || 0) -
          Number(item.received_quantity || 0)

        if (
          !Number.isFinite(quantity) ||
          quantity <= 0 ||
          quantity > remaining
        ) {
          setMessage(
            `راجع كمية الاستلام للصنف ${item.product_name || item.variant_name || ''}. الكمية المتبقية ${remaining}.`
          )
          return
        }

        selectedItems.push({
          purchase_item_id: item.id,
          quantity,
        })
      }

      if (!selectedItems.length) {
        setMessage('أدخل كمية استلام لصنف واحد على الأقل.')
        return
      }

      attempt = {
        key: crypto.randomUUID(),
        items: selectedItems,
      }

      const nextAttempts = {
        ...receiptAttempts,
        [purchaseId]: attempt,
      }

      if (!saveReceiptAttempts(nextAttempts)) return
    }

    setBusy(true)
    setMessage('')

    try {
      await receivePurchase(
        storeId,
        purchaseId,
        attempt.items,
        attempt.key
      )

      const nextAttempts = { ...receiptAttempts }
      delete nextAttempts[purchaseId]

      saveReceiptAttempts(nextAttempts)

      setMessage(
        'تم تسجيل الاستلام وتحديث المخزون بالكميات المستلمة.'
      )

      await openDetails(purchaseId)
      router.refresh()
    } catch (error) {
      setMessage(
        error instanceof Error
          ? `${error.message} يمكنك إعادة المحاولة بنفس الكميات.`
          : 'تعذر تأكيد الاستلام. أعد المحاولة بنفس الكميات.'
      )
    } finally {
      setBusy(false)
    }
  }

  const pay = async (purchase: Purchase) => {
    if (busy) return

    const existingAttempt = paymentAttempts[purchase.id]

    const amount = existingAttempt
      ? existingAttempt.amount
      : Number(paymentAmounts[purchase.id])

    const method =
      existingAttempt?.paymentMethod ||
      paymentMethods[purchase.id] ||
      'cash'

    const remaining =
      Number(purchase.total) -
      Number(purchase.amount_paid)

    if (
      !Number.isFinite(amount) ||
      amount <= 0 ||
      (!existingAttempt && amount > remaining)
    ) {
      setMessage('تحقق من مبلغ الدفعة والمبلغ المتبقي.')
      return
    }

    const attempt: PaymentAttempt =
      existingAttempt ?? {
        key: crypto.randomUUID(),
        amount,
        paymentMethod: method,
      }

    const nextAttempts = {
      ...paymentAttempts,
      [purchase.id]: attempt,
    }

    if (!savePaymentAttempts(nextAttempts)) return

    setBusy(true)
    setMessage('')

    try {
      const result = await recordSupplierPayment(
        storeId,
        purchase.id,
        attempt.amount,
        attempt.paymentMethod || 'cash',
        '',
        attempt.key
      )

      if (!result.ok) {
        setMessage(
          `${result.message} رقم المتابعة: ${result.diagnosticId}. أعد المحاولة بنفس المبلغ.`
        )
        return
      }

      const remainingAttempts = { ...nextAttempts }
      delete remainingAttempts[purchase.id]

      savePaymentAttempts(remainingAttempts)

      setPaymentAmounts((current) => ({
        ...current,
        [purchase.id]: '',
      }))

      setPurchases((current) =>
        current.map((item) =>
          item.id === purchase.id
            ? {
                ...item,
                amount_paid:
                  Number(item.amount_paid) + attempt.amount,
              }
            : item
        )
      )

      setMessage(result.message)

      if (details?.purchase.id === purchase.id) {
        await openDetails(purchase.id)
      }

      router.refresh()
    } catch {
      setMessage(
        'لم نتمكن من تأكيد نتيجة الدفع. أعد المحاولة بنفس المبلغ دون تغييره.'
      )
    } finally {
      setBusy(false)
    }
  }

  const renderPaymentControls = (purchase: Purchase) => {
    const remaining =
      Number(purchase.total) -
      Number(purchase.amount_paid)    const attempt = paymentAttempts[purchase.id]

    if (
      remaining <= 0 ||
      !purchase.supplier_id ||
      purchase.status === 'cancelled'
    ) {
      return null
    }

    return (
      <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
        <input
          className="min-w-0 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-500 sm:w-28"
          type="number"
          min="0.01"
          max={remaining}
          step="0.01"
          value={
            attempt
              ? String(attempt.amount)
              : paymentAmounts[purchase.id] ?? ''
          }
          disabled={busy || Boolean(attempt)}
          onChange={(event) =>
            setPaymentAmounts((current) => ({
              ...current,
              [purchase.id]: event.target.value,
            }))
          }
          placeholder="مبلغ الدفعة"
          aria-label="مبلغ الدفعة"
        />

        <select
          className="min-w-0 rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-500"
          value={
            attempt?.paymentMethod ||
            paymentMethods[purchase.id] ||
            'cash'
          }
          disabled={busy || Boolean(attempt)}
          onChange={(event) =>
            setPaymentMethods((current) => ({
              ...current,
              [purchase.id]: event.target.value,
            }))
          }
          aria-label="طريقة الدفع"
        >
          <option value="cash">نقدي</option>
          <option value="card">بطاقة</option>
          <option value="transfer">تحويل بنكي</option>
        </select>

        <button
          type="button"
          className="rounded-xl bg-teal-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-teal-700 disabled:opacity-50"
          disabled={
            busy ||
            (!attempt && !paymentAmounts[purchase.id])
          }
          onClick={() => pay(purchase)}
        >
          {attempt ? 'إعادة محاولة الدفع' : 'تسجيل دفعة'}
        </button>
      </div>
    )
  }

  const renderPurchaseActions = (purchase: Purchase) => {
    const canReceive = [
      'pending',
      'paid',
      'partially_received',
    ].includes(purchase.status)

    return (
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void openDetails(purchase.id)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          التفاصيل
        </button>

        {canReceive && (
          <button
            type="button"
            onClick={() => void openDetails(purchase.id)}
            className="rounded-xl bg-teal-600 px-3 py-2 text-sm font-semibold text-white transition hover:bg-teal-700"
          >
            استكمال الاستلام
          </button>
        )}

        {renderPaymentControls(purchase)}
      </div>
    )
  }

  const canReceiveDetails =
    details !== null &&
    ['pending', 'paid', 'partially_received'].includes(
      details.purchase.status
    )

  const receiptAttempt = details
    ? receiptAttempts[details.purchase.id]
    : undefined

  return (
    <main
      dir="rtl"
      className="mx-auto flex w-full min-w-0 max-w-7xl flex-col gap-6 p-3 sm:p-5 lg:p-6"
    >
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-l from-slate-950 via-slate-900 to-teal-800 p-5 text-white shadow-lg sm:p-7">
        <div className="pointer-events-none absolute -left-12 -top-16 h-48 w-48 rounded-full bg-teal-400/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 right-1/3 h-48 w-48 rounded-full bg-cyan-300/10 blur-3xl" />

        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div>
            <p className="mb-2 text-sm font-semibold text-teal-200">
              إدارة الموردين والمشتريات
            </p>

            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              مشتريات الموردين
            </h1>

            <p className="mt-2 max-w-2xl text-sm leading-7 text-slate-200">
              أنشئ فواتير الشراء، وتابع استلام الأصناف، وسجّل مدفوعات
              الموردين من مكان واحد.
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-3 text-sm font-semibold text-teal-50 backdrop-blur">
            <span className="h-2.5 w-2.5 rounded-full bg-teal-300" />
            متابعة المشتريات والمستحقات
          </div>
        </div>
      </section>

      {message && (
        <div
          role="status"
          className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-medium text-teal-800"
        >
          {message}
        </div>
      )}

      {purchaseAttempt && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          توجد محاولة إنشاء فاتورة سابقة لم يتم التأكد من نتيجتها. أعد المحاولة بنفس البيانات، ولا تنشئ فاتورة جديدة قبل التأكد من نتيجة المحاولة.
        </div>
      )}

      {Object.keys(receiptAttempts).length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          توجد محاولة استلام سابقة غير مؤكدة. افتح الفاتورة المعنية وراجع الكميات قبل إعادة المحاولة.
        </div>
      )}

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="min-w-0 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
          <p className="text-sm font-medium text-slate-500">
            إجمالي المشتريات
          </p>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">
            {money(purchasesTotal)}
          </p>
        </div>

        <div className="min-w-0 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
          <p className="text-sm font-medium text-slate-500">
            إجمالي المدفوع
          </p>
          <p className="mt-2 text-2xl font-extrabold text-teal-700">
            {money(purchasesPaid)}
          </p>
        </div>

        <div className="min-w-0 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
          <p className="text-sm font-medium text-slate-500">
            المتبقي للموردين
          </p>
          <p className="mt-2 text-2xl font-extrabold text-amber-700">
            {money(purchasesRemaining)}
          </p>
        </div>
      </section>

      <section className="min-w-0 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">
              إنشاء فاتورة شراء
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              اختر المورد والفرع، ثم أضف الأصناف والكميات المطلوبة.
            </p>
          </div>

          <span className="w-fit rounded-full bg-teal-50 px-3 py-1 text-xs font-bold text-teal-700">
            فاتورة جديدة
          </span>
        </div>

        <form onSubmit={submit} className="space-y-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-2 block text-sm font-semibold text-slate-700">
                الفرع
              </label>

              <select
                value={branchId}
                onChange={(event) => setBranchId(event.target.value)}
                disabled={purchaseFormLocked}
                required
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-800 outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-100 disabled:bg-slate-100"
              >
                <option value="">اختر الفرع</option>
                {catalog.branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-2 block text-sm font-semibold text-slate-700">
                المورد
              </label>

              <select
                value={supplierId}
                onChange={(event) =>
                  changeSupplier(event.target.value)
                }
                disabled={purchaseFormLocked}
                required
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-800 outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-100 disabled:bg-slate-100"
              >
                <option value="">اختر المورد</option>
                {catalog.suppliers.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-bold text-slate-800">
                أصناف الفاتورة
              </h3>

              <button
                type="button"
                onClick={addLine}
                disabled={purchaseFormLocked || !firstVariant}
                className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-2 text-sm font-bold text-teal-700 transition hover:bg-teal-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                + إضافة صنف
              </button>
            </div>

            {lines.map((line, index) => {
              const selectedVariant = variants.find(
                (variant) => variant.id === line.variant_id
              )

              return (
                <div
                  key={`${line.variant_id}-${index}`}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:p-4"
                >
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-700">
                      الصنف {index + 1}
                    </span>

                    {lines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeLine(index)}
                        disabled={purchaseFormLocked}
                        className="rounded-lg px-3 py-1.5 text-xs font-bold text-red-600 transition hover:bg-red-50 disabled:opacity-50"
                      >
                        حذف الصنف
                      </button>
                    )}
                  </div>                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="sm:col-span-2 lg:col-span-1">
                      <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                        المنتج / المتغير
                      </label>

                      <select
                        value={line.variant_id}
                        onChange={(event) =>
                          changeVariant(index, event.target.value)
                        }
                        disabled={purchaseFormLocked}
                        required
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-500 disabled:bg-slate-100"
                      >
                        <option value="">اختر الصنف</option>

                        {variants.map((variant) => (
                          <option key={variant.id} value={variant.id}>
                            {variant.productName}
                            {variant.sku ? ` — ${variant.sku}` : ''}
                            {variant.size ? ` — ${variant.size}` : ''}
                            {variant.color ? ` — ${variant.color}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                        الكمية
                      </label>

                      <input
                        type="number"
                        min="0.001"
                        step="0.001"
                        value={line.quantity}
                        onChange={(event) =>
                          updateLine(index, {
                            quantity: Number(event.target.value),
                          })
                        }
                        disabled={purchaseFormLocked}
                        required
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-500 disabled:bg-slate-100"
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                        تكلفة الوحدة
                      </label>

                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.unit_cost}
                        onChange={(event) =>
                          updateLine(index, {
                            unit_cost: Number(event.target.value),
                          })
                        }
                        disabled={purchaseFormLocked}
                        required
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-500 disabled:bg-slate-100"
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                        خصم الصنف
                      </label>

                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        max={line.quantity * line.unit_cost}
                        value={line.discount}
                        onChange={(event) =>
                          updateLine(index, {
                            discount: Number(event.target.value),
                          })
                        }
                        disabled={purchaseFormLocked}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-500 disabled:bg-slate-100"
                      />
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-sm">
                    <span className="text-slate-500">
                      {selectedVariant?.productName || 'إجمالي الصنف'}
                    </span>

                    <strong className="font-extrabold text-slate-900">
                      {money(
                        Math.max(
                          0,
                          line.quantity * line.unit_cost -
                            line.discount
                        )
                      )}
                    </strong>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
            <div>
              <label className="mb-2 block text-sm font-semibold text-slate-700">
                ملاحظات الفاتورة
              </label>

              <textarea
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                disabled={purchaseFormLocked}
                rows={3}
                placeholder="ملاحظات إضافية للمورد أو الفاتورة..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-100 disabled:bg-slate-100"
              />
            </div>

            <div className="flex flex-col justify-between gap-3 rounded-xl bg-slate-50 p-4">
              <div>
                <p className="text-sm font-medium text-slate-500">
                  إجمالي الفاتورة
                </p>

                <p className="mt-2 text-2xl font-extrabold text-slate-900">
                  {money(total)}
                </p>
              </div>

              <button
                type="submit"
                disabled={purchaseFormLocked || lines.length === 0}
                className="w-full rounded-xl bg-teal-600 px-5 py-3 font-bold text-white shadow-sm transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy
                  ? 'جارٍ إنشاء الفاتورة...'
                  : 'إنشاء فاتورة الشراء'}
              </button>
            </div>
          </div>
        </form>
      </section>

      <section className="min-w-0 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">
              سجل فواتير الموردين
            </h2>

            <p className="mt-1 text-sm text-slate-500">
              ابحث عن الفواتير وتابع حالة الاستلام والمدفوعات.
            </p>
          </div>

          <span className="w-fit rounded-full bg-slate-100 px-3 py-1.5 text-sm font-bold text-slate-700">
            {filteredPurchases.length} فاتورة
          </span>
        </div>

        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-2 block text-sm font-semibold text-slate-700">
              البحث
            </label>

            <input
              type="search"
              value={purchaseSearch}
              onChange={(event) =>
                setPurchaseSearch(event.target.value)
              }
              placeholder="ابحث باسم المورد أو رقم الفاتورة..."
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
            />
          </div>

          <div>
            <label className="mb-2 block text-sm font-semibold text-slate-700">
              حالة الفاتورة
            </label>

            <select
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value)
              }
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
            >
              <option value="all">كل الحالات</option>
              <option value="pending">بانتظار الاستلام</option>
              <option value="partially_received">استلام جزئي</option>
              <option value="received">تم الاستلام</option>
              <option value="paid">مدفوعة</option>
              <option value="cancelled">ملغاة</option>
            </select>
          </div>
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[850px] border-separate border-spacing-0 text-right text-sm">
            <thead>
              <tr className="bg-slate-50 text-slate-600">
                <th className="rounded-tr-xl px-4 py-3 font-bold">
                  رقم الفاتورة
                </th>
                <th className="px-4 py-3 font-bold">المورد</th>
                <th className="px-4 py-3 font-bold">التاريخ</th>
                <th className="px-4 py-3 font-bold">الإجمالي</th>
                <th className="px-4 py-3 font-bold">المدفوع</th>
                <th className="px-4 py-3 font-bold">المتبقي</th>
                <th className="px-4 py-3 font-bold">الحالة</th>
                <th className="rounded-tl-xl px-4 py-3 font-bold">
                  الإجراءات
                </th>
              </tr>
            </thead>

            <tbody>
              {filteredPurchases.map((purchase) => {
                const remaining = Math.max(
                  0,
                  purchase.total - purchase.amount_paid
                )

                return (
                  <tr
                    key={purchase.id}
                    className="transition hover:bg-slate-50/70"
                  >
                    <td className="border-b border-slate-100 px-4 py-4 font-semibold text-slate-800">
                      <span className="block max-w-[150px] truncate">
                        {purchase.id}
                      </span>
                    </td>

                    <td className="border-b border-slate-100 px-4 py-4 font-medium text-slate-700">
                      {getSupplierName(purchase)}
                    </td>

                    <td className="border-b border-slate-100 px-4 py-4 text-slate-600">
                      {purchase.created_at
                        ? new Date(
                            purchase.created_at
                          ).toLocaleDateString('ar-EG')
                        : '—'}
                    </td>

                    <td className="border-b border-slate-100 px-4 py-4 font-bold text-slate-800">
                      {money(purchase.total)}
                    </td>

                    <td className="border-b border-slate-100 px-4 py-4 font-semibold text-teal-700">
                      {money(purchase.amount_paid)}
                    </td>

                    <td className="border-b border-slate-100 px-4 py-4 font-semibold text-amber-700">
                      {money(remaining)}
                    </td>

                    <td className="border-b border-slate-100 px-4 py-4">
                      <span
                        className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${statusStyle(
                          purchase.status
                        )}`}
                      >
                        {purchaseStatus(purchase.status)}
                      </span>
                    </td>

                    <td className="border-b border-slate-100 px-4 py-4">
                      {renderPurchaseActions(purchase)}
                    </td>
                  </tr>
                )
              })}

              {filteredPurchases.length === 0 && (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-12 text-center text-slate-500"
                  >
                    {purchases.length === 0
                      ? 'لا توجد فواتير مشتريات حتى الآن.'
                      : 'لا توجد فواتير تطابق البحث أو الفلتر المحدد.'}
                  </td>
                </tr>
              )}
            </tbody>          </table>
        </div>

        <div className="space-y-3 md:hidden">
          {filteredPurchases.map((purchase) => {
            const remaining = Math.max(
              0,
              purchase.total - purchase.amount_paid
            )

            return (
              <article
                key={purchase.id}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-500">
                      رقم الفاتورة
                    </p>

                    <p className="mt-1 break-all text-sm font-extrabold text-slate-900">
                      {purchase.id}
                    </p>
                  </div>

                  <span
                    className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${statusStyle(
                      purchase.status
                    )}`}
                  >
                    {purchaseStatus(purchase.status)}
                  </span>
                </div>

                <div className="mt-4">
                  <p className="text-xs font-medium text-slate-500">
                    المورد
                  </p>

                  <p className="mt-1 font-bold text-slate-800">
                    {getSupplierName(purchase)}
                  </p>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs text-slate-500">الإجمالي</p>
                    <p className="mt-1 font-bold text-slate-900">
                      {money(purchase.total)}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-slate-500">التاريخ</p>
                    <p className="mt-1 font-semibold text-slate-700">
                      {purchase.created_at
                        ? new Date(
                            purchase.created_at
                          ).toLocaleDateString('ar-EG')
                        : '—'}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-slate-500">المدفوع</p>
                    <p className="mt-1 font-semibold text-teal-700">
                      {money(purchase.amount_paid)}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs text-slate-500">المتبقي</p>
                    <p className="mt-1 font-semibold text-amber-700">
                      {money(remaining)}
                    </p>
                  </div>
                </div>

                <div className="mt-4 border-t border-slate-100 pt-3">
                  {renderPurchaseActions(purchase)}
                </div>
              </article>
            )
          })}

          {filteredPurchases.length === 0 && (
            <div className="rounded-xl border border-dashed border-slate-300 px-4 py-10 text-center text-sm text-slate-500">
              {purchases.length === 0
                ? 'لا توجد فواتير مشتريات حتى الآن.'
                : 'لا توجد فواتير تطابق البحث أو الفلتر المحدد.'}
            </div>
          )}
        </div>
      </section>

      {(detailsLoading || detailsError || details) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-6"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeDetails()
            }
          }}
        >
          <section className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-slate-100 bg-white px-4 py-4 sm:px-6">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  تفاصيل فاتورة الشراء
                </h2>

                <p className="mt-1 text-xs text-slate-500">
                  مراجعة الأصناف والاستلام والمدفوعات
                </p>
              </div>

              <button
                type="button"
                onClick={closeDetails}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-600 transition hover:bg-slate-50"
              >
                إغلاق
              </button>
            </div>

            <div className="space-y-5 p-4 sm:p-6">
              {detailsLoading && (
                <div className="py-12 text-center text-sm font-semibold text-slate-500">
                  جارٍ تحميل تفاصيل الفاتورة...
                </div>
              )}

              {detailsError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
                >
                  {detailsError}
                </div>
              )}

              {details && (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <div className="rounded-xl bg-slate-50 p-4">
                      <p className="text-xs font-medium text-slate-500">
                        المورد
                      </p>

                      <p className="mt-2 font-bold text-slate-900">
                        {details.purchase.supplier?.name ||
                          getSupplierName(
                            purchases.find(
                              (item) =>
                                item.id === details.purchase.id
                            ) || {
                              id: details.purchase.id,
                              status: details.purchase.status,
                              total: details.purchase.total_amount,
                              amount_paid:
                                details.purchase.paid_amount,
                              notes: details.purchase.notes,
                              created_at:
                                details.purchase.created_at,
                              supplier_id: null,
                            }
                          )}
                      </p>
                    </div>

                    <div className="rounded-xl bg-slate-50 p-4">
                      <p className="text-xs font-medium text-slate-500">
                        رقم الفاتورة
                      </p>

                      <p className="mt-2 break-all text-sm font-bold text-slate-900">
                        {details.purchase.id}
                      </p>
                    </div>

                    <div className="rounded-xl bg-slate-50 p-4">
                      <p className="text-xs font-medium text-slate-500">
                        حالة الفاتورة
                      </p>

                      <span
                        className={`mt-2 inline-flex rounded-full px-3 py-1 text-xs font-bold ${statusStyle(
                          details.purchase.status
                        )}`}
                      >
                        {purchaseStatus(details.purchase.status)}
                      </span>
                    </div>
                  </div>

                  {details.purchase.branch && (
                    <div className="rounded-xl bg-slate-50 p-4">
                      <p className="text-xs font-medium text-slate-500">
                        الفرع
                      </p>

                      <p className="mt-2 font-bold text-slate-900">
                        {details.purchase.branch.name}
                      </p>
                    </div>
                  )}

                  <div>
                    <h3 className="mb-3 font-extrabold text-slate-900">
                      أصناف الفاتورة
                    </h3>

                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full min-w-[650px] text-right text-sm">
                        <thead className="bg-slate-50 text-slate-600">
                          <tr>
                            <th className="px-4 py-3">الصنف</th>
                            <th className="px-4 py-3">الكمية</th>
                            <th className="px-4 py-3">المستلم</th>
                            <th className="px-4 py-3">تكلفة الوحدة</th>
                            <th className="px-4 py-3">الإجمالي</th>
                          </tr>
                        </thead>

                        <tbody>
                          {details.items.map((item) => (
                            <tr
                              key={item.id}
                              className="border-t border-slate-100"
                            >
                              <td className="px-4 py-3 font-semibold text-slate-800">
                                {item.product_name ||
                                  item.variant_name ||
                                  item.variant?.sku ||
                                  '—'}
                              </td>

                              <td className="px-4 py-3 text-slate-700">
                                {item.quantity}
                              </td>

                              <td className="px-4 py-3 font-semibold text-teal-700">
                                {item.received_quantity ?? 0}
                              </td>

                              <td className="px-4 py-3 text-slate-700">
                                {money(item.unit_cost)}
                              </td>

                              <td className="px-4 py-3 font-bold text-slate-900">
                                {money(
                                  item.quantity * item.unit_cost -
                                    Number(item.discount || 0)
                                )}
                              </td>
                            </tr>
                          ))}

                          {details.items.length === 0 && (
                            <tr>
                              <td
                                colSpan={5}
                                className="px-4 py-8 text-center text-slate-500"
                              >
                                لا توجد أصناف مسجلة في هذه الفاتورة.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {canReceiveDetails && (
                    <div className="rounded-xl border border-teal-100 bg-teal-50/50 p-4">
                      <h3 className="mb-3 font-extrabold text-slate-900">
                        تسجيل استلام الأصناف
                      </h3>

                      <p className="mb-4 text-sm text-slate-600">
                        أدخل الكمية التي تم استلامها لكل صنف. يمكنك تسجيل
                        الاستلام على مراحل.
                      </p>

                      <div className="space-y-3">
                        {details.items.map((item) => {
                          const remainingQuantity = Math.max(
                            0,
                            item.quantity -
                              Number(item.received_quantity || 0)
                          )

                          return (
                            <div
                              key={item.id}
                              className="grid grid-cols-1 items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-[1fr_130px]"
                            >
                              <div>
                                <p className="font-bold text-slate-800">
                                  {item.product_name ||
                                    item.variant_name ||
                                    item.variant?.sku ||
                                    'الصنف'}
                                </p>

                                <p className="mt-1 text-xs text-slate-500">
                                  المتبقي للاستلام: {remainingQuantity}
                                </p>
                              </div>

                              <input
                                type="number"
                                min="0"
                                max={remainingQuantity}
                                step="0.001"
                                value={
                                  receiptQuantities[item.id] ?? ''
                                }
                                onChange={(event) =>
                                  setReceiptQuantities((current) => ({
                                    ...current,
                                    [item.id]: event.target.value,
                                  }))
                                }
                                disabled={
                                  busy ||
                                  remainingQuantity <= 0 ||
                                  Boolean(receiptAttempt)
                                }
                                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-500 disabled:bg-slate-100"
                              />
                            </div>
                          )
                        })}
                      </div>

                      {receiptAttempt && (
                        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                          توجد محاولة استلام سابقة لم يتم التأكد من نتيجتها. أعد المحاولة بنفس الكميات.
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => void receive()}
                        disabled={
                          busy ||
                          details.items.every(
                            (item) =>
                              item.quantity -
                                Number(item.received_quantity || 0) <=
                              0
                          )
                        }
                        className="mt-4 w-full rounded-xl bg-teal-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {busy
                          ? 'جارٍ تسجيل الاستلام...'
                          : receiptAttempt
                            ? 'إعادة محاولة الاستلام'
                            : 'تسجيل استلام الكميات'}
                      </button>
                    </div>
                  )}

                  <div className="rounded-xl border border-slate-200 p-4">
                    <h3 className="mb-3 font-extrabold text-slate-900">
                      ملخص الحساب
                    </h3>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <p className="text-xs text-slate-500">
                          إجمالي الفاتورة
                        </p>

                        <p className="mt-1 font-extrabold text-slate-900">
                          {money(details.purchase.total_amount)}
                        </p>
                      </div>

                      <div>
                        <p className="text-xs text-slate-500">
                          إجمالي المدفوع
                        </p>

                        <p className="mt-1 font-extrabold text-teal-700">
                          {money(details.purchase.paid_amount)}
                        </p>
                      </div>

                      <div>
                        <p className="text-xs text-slate-500">
                          المبلغ المتبقي
                        </p>

                        <p className="mt-1 font-extrabold text-amber-700">
                          {money(details.purchase.remaining_amount)}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div>
                    <h3 className="mb-3 font-extrabold text-slate-900">
                      سجل الدفعات
                    </h3>

                    {details.payments.length > 0 ? (
                      <div className="space-y-2">
                        {details.payments.map((payment) => (
                          <div
                            key={payment.id}
                            className="flex flex-col justify-between gap-2 rounded-xl border border-slate-200 p-3 sm:flex-row sm:items-center"
                          >
                            <div>
                              <p className="font-bold text-slate-800">
                                {paymentMethodLabel(
                                  payment.payment_method
                                )}
                              </p>

                              <p className="mt-1 text-xs text-slate-500">
                                {payment.created_at
                                  ? new Date(
                                      payment.created_at
                                    ).toLocaleString('ar-EG')
                                  : '—'}
                              </p>
                            </div>

                            <p className="font-extrabold text-teal-700">
                              {money(payment.amount)}
                            </p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                        لا توجد دفعات مسجلة لهذه الفاتورة.
                      </p>
                    )}
                  </div>

                  {details.purchase.notes && (
                    <div className="rounded-xl bg-slate-50 p-4">
                      <h3 className="mb-2 font-bold text-slate-800">
                        ملاحظات الفاتورة
                      </h3>

                      <p className="whitespace-pre-wrap text-sm leading-7 text-slate-600">
                        {details.purchase.notes}
                      </p>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
        </div>
      )}
    </main>
  )
}