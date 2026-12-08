'use client'

import { useEffect, useMemo, useState } from 'react'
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

type PurchaseDetails = {
  id: string
  status: string
  total: number
  amount_paid: number
  notes: string | null
  created_at: string
  posted_at?: string | null
  supplier?: {
    id: string
    name: string
    phone?: string | null
  } | null
  branch?: { id: string; name: string } | null
  items?: Array<{
    id: string
    quantity: number
    received_quantity?: number
    unit_cost: number
    discount?: number
    product_variant_id?: string
    variant?: {
      id: string
      sku?: string | null
      barcode?: string | null
      size?: string | null
      color?: string | null
      product_name?: string | null
    }
  }>
  payments?: Array<{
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
    pending: 'مسودة / بانتظار الاستلام',
    paid: 'مدفوعة',
    received: 'تم الاستلام بالكامل',
    partially_received: 'استلام جزئي',
    cancelled: 'ملغاة',
  }

  return labels[status] || status
}

function statusStyle(status: string) {
  if (status === 'received') {
    return 'bg-green-50 text-green-700 dark:bg-green-950/40 dark:text-green-300'
  }

  if (status === 'paid') {
    return 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
  }

  if (status === 'cancelled') {
    return 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
  }

  return 'bg-orange-50 text-orange-700 dark:bg-orange-950/40 dark:text-orange-300'
}

function normalizePurchase(row: any): Purchase {
  return {
    ...row,
    amount_paid: Number(row.amount_paid ?? row.paid_amount ?? 0),
    total: Number(row.total ?? 0),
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
        (item) =>          !!item &&
          typeof item.purchase_item_id === 'string' &&
          typeof item.quantity === 'number' &&
          Number.isFinite(item.quantity) &&
          item.quantity > 0
      )
    )
  })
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
        map.set(`${item.product_variant_id}:${item.supplier_id}`, cost)
      }
    }

    return map
  }, [catalog.variantSuppliers])

  const firstVariant = variants[0]

  const getVariantCostForSupplier = (
    variantId: string,
    selectedSupplierId: string
  ) =>
    supplierCostMap.get(`${variantId}:${selectedSupplierId}`) ??
    Number(variants.find((variant) => variant.id === variantId)?.cost ?? 0)

  const hasSupplierSpecificCost = (
    variantId: string,
    selectedSupplierId: string
  ) => supplierCostMap.has(`${variantId}:${selectedSupplierId}`)

  const [purchases, setPurchases] = useState<Purchase[]>(
    initialPurchases.map(normalizePurchase)
  )

  const [branchId, setBranchId] = useState(
    catalog.branches[0]?.id ?? ''
  )

  const [supplierId, setSupplierId] = useState('')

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

  useEffect(() => {
    setPurchases(initialPurchases.map(normalizePurchase))
  }, [initialPurchases])

  useEffect(() => {
    const storageKey = PURCHASE_ATTEMPT_STORAGE_KEY(storeId)

    try {
      const saved = sessionStorage.getItem(storageKey)
      if (!saved) return

      const parsed: unknown = JSON.parse(saved)

      if (isValidPurchaseAttempt(parsed)) {
        setPurchaseAttempt(parsed)
        setMessage(
          'تم استعادة محاولة فاتورة شراء غير مؤكدة. أعد المحاولة بنفس الفاتورة.'
        )
      } else {
        sessionStorage.removeItem(storageKey)
      }
    } catch {
      try {
        sessionStorage.removeItem(storageKey)
      } catch {
        // تجاهل تعذر الوصول إلى التخزين.
      }
    }
  }, [storeId])

  useEffect(() => {
    const storageKey = PAYMENT_ATTEMPTS_STORAGE_KEY(storeId)

    try {
      const saved = sessionStorage.getItem(storageKey)
      if (!saved) return

      const parsed: unknown = JSON.parse(saved)

      if (isValidPaymentAttempts(parsed)) {
        setPaymentAttempts(parsed)

        if (Object.keys(parsed).length > 0) {
          setMessage(
            'تم استعادة محاولة دفع مورد غير مؤكدة. أعد المحاولة بنفس المبلغ دون تغييره.'
          )
        }
      } else {
        sessionStorage.removeItem(storageKey)
      }
    } catch {
      try {
        sessionStorage.removeItem(storageKey)
      } catch {
        // تجاهل تعذر الوصول إلى التخزين.
      }
    }
  }, [storeId])

  useEffect(() => {
    const storageKey = RECEIPT_ATTEMPTS_STORAGE_KEY(storeId)

    try {
      const saved = sessionStorage.getItem(storageKey)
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
        sessionStorage.removeItem(storageKey)
      }
    } catch {
      try {
        sessionStorage.removeItem(storageKey)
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
          ? getVariantCostForSupplier(line.variant_id, nextSupplierId)
          : Number(
              variants.find((variant) => variant.id === line.variant_id)?.cost ?? 0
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
        unit_cost: supplierId          ? getVariantCostForSupplier(firstVariant.id, supplierId)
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

  const openDetails = async (id: string) => {
    setDetails(null)
    setDetailsError('')
    setDetailsLoading(true)

    try {
      const result = (await getPurchaseDetailsAction(
        id
      )) as PurchaseDetails

      setDetails(result)

      const attempt = receiptAttempts[id]

      if (attempt) {
        const restored: Record<string, string> = {}

        for (const item of attempt.items) {
          restored[item.purchase_item_id] = String(item.quantity)
        }

        setReceiptQuantities(restored)
      } else {
        const initial: Record<string, string> = {}

        for (const item of result.items || []) {
          initial[item.id] = ''
        }

        setReceiptQuantities(initial)
      }

      setPurchases((current) =>
        current.map((purchase) =>
          purchase.id === id
            ? {
                ...purchase,
                status: result.status,
                total: Number(result.total || 0),
                amount_paid: Number(result.amount_paid || 0),
              }
            : purchase
        )
      )
    } catch (error) {
      setDetailsError(
        error instanceof Error
          ? error.message
          : 'تعذر تحميل تفاصيل الفاتورة'
      )
    } finally {
      setDetailsLoading(false)
    }
  }

  const submit = async () => {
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
      }

      const input: PurchaseInput = {
        branchId,
        supplierId,
        notes: '',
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
            notes: null,
            created_at: new Date().toISOString(),
            supplier_id: attempt.input.supplierId,
            supplier: attempt.input.supplierId
              ? {
                  id: attempt.input.supplierId,
                  name:
                    catalog.suppliers.find(
                      (item) =>
                        item.id === attempt.input.supplierId
                    )?.name || 'مورد',
                }
              : null,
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
        // المفتاح نفسه يظل آمناً في قاعدة البيانات.
      }

      setMessage('تم إنشاء فاتورة الشراء كمسودة.')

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

  const receive = async () => {
    if (busy || !details) return

    const existingAttempt = receiptAttempts[details.id]

    let attempt = existingAttempt

    if (!attempt) {
      const selectedItems: ReceiptItem[] = []

      for (const item of details.items || []) {
        const rawQuantity = receiptQuantities[item.id]

        if (
          rawQuantity === undefined ||          rawQuantity.trim() === ''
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
            `راجع كمية الاستلام للصنف ${item.variant?.product_name || ''}. الكمية المطلوبة لا تتجاوز المتبقي (${remaining}).`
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
        [details.id]: attempt,
      }

      if (!saveReceiptAttempts(nextAttempts)) return
    }

    setBusy(true)
    setMessage('')

    try {
      await receivePurchase(
        storeId,
        details.id,
        attempt.items,
        attempt.key
      )

      const nextAttempts = { ...receiptAttempts }
      delete nextAttempts[details.id]
      saveReceiptAttempts(nextAttempts)

      setMessage(
        'تم تسجيل الاستلام وتحديث المخزون ورصيد المورد بالكميات المستلمة فقط.'
      )

      await openDetails(details.id)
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

    try {
      sessionStorage.setItem(
        PAYMENT_ATTEMPTS_STORAGE_KEY(storeId),
        JSON.stringify(nextAttempts)
      )
    } catch {
      setMessage(
        'تعذر حفظ محاولة دفع المورد. لم يتم إرسال الدفعة.'
      )
      return
    }

    setPaymentAttempts(nextAttempts)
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
          `${result.message} (${result.diagnosticId}) أعد المحاولة بنفس المبلغ.`
        )
        return
      }

      const remainingAttempts = { ...nextAttempts }
      delete remainingAttempts[purchase.id]

      setPaymentAttempts(remainingAttempts)

      try {
        if (Object.keys(remainingAttempts).length > 0) {
          sessionStorage.setItem(
            PAYMENT_ATTEMPTS_STORAGE_KEY(storeId),
            JSON.stringify(remainingAttempts)
          )
        } else {
          sessionStorage.removeItem(
            PAYMENT_ATTEMPTS_STORAGE_KEY(storeId)
          )
        }
      } catch {
        // لا ننشئ مفتاحاً جديداً بسبب تعذر مسح التخزين.
      }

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

      if (details?.id === purchase.id) {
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

  const getSupplierName = (id: string | null) =>
    catalog.suppliers.find(
      (supplier) => supplier.id === id
    )?.name || 'بدون مورد'

  const renderPaymentControls = (purchase: Purchase) => {
    const remaining =
      Number(purchase.total) -
      Number(purchase.amount_paid)

    const attempt = paymentAttempts[purchase.id]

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
          className="dokkan-input min-w-0 w-full sm:w-28"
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
          className="dokkan-input min-w-0"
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
          className="dokkan-primary rounded-xl px-4 py-2 text-sm font-bold disabled:opacity-50"
          disabled={
            busy ||
            (!attempt && !paymentAmounts[purchase.id])
          }
          onClick={() => pay(purchase)}
        >
          {attempt ? 'إعادة محاولة الدفع' : 'تسجيل الدفع'}
        </button>
      </div>
    )  }

  const renderPurchaseActions = (purchase: Purchase) => {
    const canReceive =
      purchase.status === 'pending' ||
      purchase.status === 'paid' ||
      purchase.status === 'partially_received'

    return (
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={detailsLoading || busy}
          onClick={() => openDetails(purchase.id)}
          className="dokkan-surface rounded-lg px-3 py-2 text-xs font-bold transition hover:opacity-80 disabled:opacity-50"
        >
          التفاصيل
        </button>

        {canReceive && (
          <button
            type="button"
            className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs font-bold text-green-700 transition hover:bg-green-100 disabled:opacity-50 dark:border-green-900 dark:bg-green-950/40 dark:text-green-300"
            disabled={busy || detailsLoading}
            onClick={() => openDetails(purchase.id)}
          >
            {purchase.status === 'partially_received'
              ? 'استكمال الاستلام'
              : 'استلام جزئي / كلي'}
          </button>
        )}

        {renderPaymentControls(purchase)}
      </div>
    )
  }

  const canReceiveDetails =
    details &&
    (details.status === 'pending' ||
      details.status === 'paid' ||
      details.status === 'partially_received')

  const receiptAttempt = details
    ? receiptAttempts[details.id]
    : undefined

  return (
    <main
      className="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-5 p-3 sm:gap-6 sm:p-5 lg:p-6"
      dir="rtl"
    >
      <header className="dokkan-panel">
        <p className="text-xs font-semibold text-slate-500 sm:text-sm">
          إدارة المشتريات
        </p>

        <h1 className="mt-2 text-xl font-extrabold text-slate-900 dark:text-white sm:text-2xl">
          فواتير الشراء ومدفوعات الموردين
        </h1>

        <p className="mt-2 text-xs leading-6 text-slate-500 dark:text-slate-400 sm:text-sm">
          إنشاء فواتير الشراء ومتابعة الاستلام الجزئي والمدفوعات وتفاصيل كل فاتورة
        </p>
      </header>

      {message && (
        <div
          role="status"
          className="dokkan-panel-muted rounded-xl p-4 text-sm font-semibold leading-6"
        >
          {message}
        </div>
      )}

      {purchaseAttempt && (
        <div className="rounded-xl border border-orange-200 bg-orange-50 p-4 text-sm font-semibold text-orange-800 dark:border-orange-900 dark:bg-orange-950/30 dark:text-orange-300">
          توجد محاولة إنشاء فاتورة لم يتم تأكيد نتيجتها بعد.
          أعد المحاولة بنفس البيانات حتى لا يتم إنشاء فاتورة مكررة.
        </div>
      )}

      {Object.keys(receiptAttempts).length > 0 && (
        <div className="rounded-xl border border-orange-200 bg-orange-50 p-4 text-sm font-semibold text-orange-800 dark:border-orange-900 dark:bg-orange-950/30 dark:text-orange-300">
          توجد محاولة استلام غير مؤكدة. افتح الفاتورة المعنية وأعد المحاولة بنفس الكميات.
        </div>
      )}

      <section className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <article className="dokkan-card">
          <p className="dokkan-text-muted text-sm">
            إجمالي المشتريات
          </p>
          <p className="mt-2 break-words text-xl font-extrabold">
            {money(purchasesTotal)}
          </p>
        </article>

        <article className="dokkan-card">
          <p className="dokkan-text-muted text-sm">
            إجمالي المدفوع
          </p>
          <p className="mt-2 break-words text-xl font-extrabold text-green-700 dark:text-green-400">
            {money(purchasesPaid)}
          </p>
        </article>

        <article className="dokkan-card">
          <p className="dokkan-text-muted text-sm">
            إجمالي المتبقي للموردين
          </p>
          <p className="mt-2 break-words text-xl font-extrabold text-orange-600 dark:text-orange-400">
            {money(purchasesRemaining)}
          </p>
        </article>
      </section>

      <section className="dokkan-card min-w-0">
        <div className="mb-5">
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
            فاتورة شراء جديدة
          </h2>

          <p className="dokkan-text-muted mt-1 text-xs leading-6">
            اختر الفرع والمورد ثم أضف الأصناف والكميات والتكاليف
          </p>
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="dokkan-label min-w-0 text-sm font-semibold">
            الفرع
            <select
              className="dokkan-input mt-2 w-full min-w-0 p-3 text-base"
              value={branchId}
              onChange={(event) =>
                setBranchId(event.target.value)
              }
              disabled={purchaseFormLocked}
            >
              <option value="">اختر الفرع</option>
              {catalog.branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </select>
          </label>

          <label className="dokkan-label min-w-0 text-sm font-semibold">
            المورد
            <select
              className="dokkan-input mt-2 w-full min-w-0 p-3 text-base"
              value={supplierId}
              onChange={(event) =>
                changeSupplier(event.target.value)
              }
              disabled={purchaseFormLocked}
            >
              <option value="" disabled>
                اختر المورد
              </option>
              {catalog.suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-bold text-slate-800 dark:text-slate-100">
              أصناف الفاتورة
            </h3>

            <span className="rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
              {lines.length.toLocaleString('ar-EG')} صنف
            </span>
          </div>

          {!variants.length && (
            <div className="rounded-xl border border-dashed border-orange-300 bg-orange-50 p-5 text-center dark:border-orange-800 dark:bg-orange-950/20">
              <p className="font-bold text-orange-800 dark:text-orange-300">
                لا توجد أصناف متاحة للشراء
              </p>
              <p className="mt-2 text-sm text-orange-700 dark:text-orange-400">
                أضف منتجًا ومتغيرًا من قسم المنتجات أولاً.
              </p>
            </div>
          )}

          <div className="space-y-3">
            {lines.map((line, index) => {
              const selectedVariant = variants.find(
                (variant) => variant.id === line.variant_id
              )

              const lineTotal =
                line.quantity * line.unit_cost -
                line.discount

              return (
                <article
                  key={`${index}-${line.variant_id}`}
                  className="dokkan-panel-muted min-w-0 rounded-xl p-3 sm:p-4"
                >
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <p className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
                      الصنف رقم {index + 1}
                    </p>

                    <button
                      type="button"
                      disabled={
                        purchaseFormLocked || lines.length <= 1
                      }
                      onClick={() => removeLine(index)}
                      className="rounded-lg px-3 py-2 text-xs font-bold text-red-600 transition hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950/30"
                    >
                      حذف الصنف
                    </button>
                  </div>

                  <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="dokkan-label min-w-0 text-xs font-semibold sm:col-span-2">
                      المنتج والمتغير
                      <select
                        className="dokkan-input mt-2 w-full min-w-0 p-3 text-sm"
                        value={line.variant_id}
                        disabled={purchaseFormLocked}
                        onChange={(event) =>
                          changeVariant(index, event.target.value)
                        }
                      >
                        {variants.map((variant) => (
                          <option
                            key={variant.id}
                            value={variant.id}
                          >
                            {variant.productName}
                            {' · '}
                            {variant.size ?? '-'}
                            {' · '}
                            {variant.color ?? '-'}
                            {variant.sku
                              ? ` · ${variant.sku}`
                              : ''}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="dokkan-label min-w-0 text-xs font-semibold">
                      الكمية
                      <input
                        className="dokkan-input mt-2 w-full min-w-0 p-3 text-base"
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={line.quantity}
                        disabled={purchaseFormLocked}
                        onChange={(event) =>
                          updateLine(index, {
                            quantity: Number(event.target.value),
                          })
                        }
                      />
                    </label>

                    <label className="dokkan-label min-w-0 text-xs font-semibold">
                      تكلفة الوحدة
                      <input
                        className="dokkan-input mt-2 w-full min-w-0 p-3 text-base"
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.unit_cost}
                        disabled={purchaseFormLocked}
                        onChange={(event) =>                          updateLine(index, {
                            unit_cost: Number(event.target.value),
                          })
                        }
                      />
                    {supplierId && (
                      <span className="dokkan-text-muted mt-1 block text-[11px] leading-5">
                        {hasSupplierSpecificCost(line.variant_id, supplierId)
                          ? 'تم تعبئة التكلفة من تكلفة هذا المورد المسجلة للمتغير.'
                          : 'لا توجد تكلفة مسجلة لهذا المورد لهذا المتغير؛ تم استخدام التكلفة العامة ويمكنك تعديلها.'}
                      </span>
                    )}
                    </label>

                    <label className="dokkan-label min-w-0 text-xs font-semibold">
                      الخصم
                      <input
                        className="dokkan-input mt-2 w-full min-w-0 p-3 text-base"
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.discount}
                        disabled={purchaseFormLocked}
                        onChange={(event) =>
                          updateLine(index, {
                            discount: Number(event.target.value),
                          })
                        }
                      />
                    </label>

                    <div className="dokkan-surface flex min-w-0 flex-col justify-center rounded-xl p-3">
                      <span className="dokkan-text-muted text-xs">
                        إجمالي الصنف
                      </span>

                      <strong
                        className={`mt-1 break-words text-base ${
                          lineTotal < 0
                            ? 'text-red-600'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {money(lineTotal)}
                      </strong>

                      {selectedVariant && (
                        <span className="dokkan-text-muted mt-1 break-all text-xs">
                          {selectedVariant.sku ||
                            'بدون باركود / SKU'}
                        </span>
                      )}
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        </div>

        <div className="mt-5 flex min-w-0 flex-col gap-4 border-t border-slate-200 pt-5 dark:border-slate-700">
          <button
            type="button"
            disabled={!firstVariant || purchaseFormLocked}
            onClick={addLine}
            className="w-full rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-bold text-blue-700 transition hover:bg-blue-100 disabled:opacity-50 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300 sm:w-fit"
          >
            + إضافة صنف آخر
          </button>

          <div className="dokkan-panel-muted flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl p-4">
            <span className="font-bold">
              إجمالي فاتورة الشراء
            </span>
            <strong className="break-words text-xl font-extrabold">
              {money(total)}
            </strong>
          </div>

          <button
            type="button"
            className="dokkan-primary w-full rounded-xl px-5 py-3.5 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50"
            disabled={
              busy ||
              (!purchaseAttempt &&
                (!supplierId || !branchId || !lines.length || !variants.length))
            }
            onClick={submit}
          >
            {busy
              ? 'جارٍ الحفظ...'
              : purchaseAttempt
                ? 'إعادة المحاولة بنفس الفاتورة'
                : 'حفظ مسودة فاتورة الشراء'}
          </button>
        </div>
      </section>

      <section className="dokkan-card min-w-0">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
              سجل فواتير الشراء
            </h2>
            <p className="dokkan-text-muted mt-1 text-xs">
              متابعة الاستلام والمدفوعات والمتبقي وتفاصيل كل فاتورة
            </p>
          </div>

          <span className="dokkan-panel-muted rounded-lg px-3 py-2 text-xs font-bold">
            {purchases.length.toLocaleString('ar-EG')} فاتورة
          </span>
        </div>

        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full min-w-[1000px] text-right text-sm">
            <thead className="dokkan-panel-muted">
              <tr>
                <th className="p-4">التاريخ</th>
                <th className="p-4">المورد</th>
                <th className="p-4">الحالة</th>
                <th className="p-4">الإجمالي</th>
                <th className="p-4">المدفوع</th>
                <th className="p-4">المتبقي</th>
                <th className="p-4">الإجراءات</th>
              </tr>
            </thead>

            <tbody>
              {purchases.map((purchase) => {
                const remaining =
                  Number(purchase.total) -
                  Number(purchase.amount_paid)

                return (
                  <tr
                    key={purchase.id}
                    className="border-t border-slate-200 transition hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/40"
                  >
                    <td className="p-4 text-xs text-slate-600 dark:text-slate-300">
                      {new Date(
                        purchase.created_at
                      ).toLocaleDateString('ar-EG')}
                    </td>

                    <td className="p-4 font-semibold">
                      {purchase.supplier?.name ||
                        getSupplierName(purchase.supplier_id)}
                    </td>

                    <td className="p-4">
                      <span
                        className={`whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-bold ${statusStyle(
                          purchase.status
                        )}`}
                      >
                        {purchaseStatus(purchase.status)}
                      </span>
                    </td>

                    <td className="p-4 font-bold">
                      {money(purchase.total)}
                    </td>

                    <td className="p-4 font-semibold text-green-700 dark:text-green-400">
                      {money(purchase.amount_paid)}
                    </td>

                    <td className="p-4 font-semibold text-orange-600 dark:text-orange-400">
                      {money(remaining)}
                    </td>

                    <td className="p-4">
                      {renderPurchaseActions(purchase)}
                    </td>
                  </tr>
                )
              })}

              {!purchases.length && (
                <tr>
                  <td
                    colSpan={7}
                    className="p-12 text-center text-slate-500 dark:text-slate-400"
                  >
                    لا توجد فواتير شراء حتى الآن
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-3 lg:hidden">
          {purchases.map((purchase) => {
            const remaining =
              Number(purchase.total) -
              Number(purchase.amount_paid)

            return (
              <article
                key={purchase.id}
                className="dokkan-panel-muted min-w-0 rounded-xl p-4"
              >
                <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {purchase.supplier?.name ||
                        getSupplierName(purchase.supplier_id)}
                    </p>

                    <p className="dokkan-text-muted mt-2 text-xs">
                      {new Date(
                        purchase.created_at
                      ).toLocaleDateString('ar-EG')}
                    </p>
                  </div>

                  <span
                    className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ${statusStyle(
                      purchase.status
                    )}`}
                  >
                    {purchaseStatus(purchase.status)}
                  </span>
                </div>

                <div className="dokkan-surface mt-4 grid grid-cols-2 gap-3 rounded-xl p-3">
                  <div>
                    <p className="dokkan-text-muted text-xs">
                      الإجمالي
                    </p>
                    <p className="mt-1 break-words text-sm font-extrabold">
                      {money(purchase.total)}
                    </p>
                  </div>

                  <div>
                    <p className="dokkan-text-muted text-xs">
                      المدفوع
                    </p>
                    <p className="mt-1 break-words text-sm font-bold text-green-700 dark:text-green-400">
                      {money(purchase.amount_paid)}
                    </p>
                  </div>

                  <div className="col-span-2 border-t border-slate-200 pt-3 dark:border-slate-700">
                    <p className="dokkan-text-muted text-xs">
                      المتبقي للمورد
                    </p>
                    <p className="mt-1 break-words text-sm font-extrabold text-orange-600 dark:text-orange-400">
                      {money(remaining)}
                    </p>
                  </div>
                </div>

                <div className="mt-4">
                  {renderPurchaseActions(purchase)}
                </div>
              </article>
            )
          })}

          {!purchases.length && (
            <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center dark:border-slate-700">
              <p className="font-bold text-slate-700 dark:text-slate-200">
                لا توجد فواتير شراء حتى الآن
              </p>
              <p className="dokkan-text-muted mt-2 text-xs">
                ستظهر الفواتير هنا بعد إنشائها.
              </p>
            </div>
          )}
        </div>
      </section>

      {(detailsLoading || detailsError || details) && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-slate-950/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={(event) => {            if (
              event.target === event.currentTarget &&
              !detailsLoading &&
              !busy
            ) {
              setDetails(null)
              setDetailsError('')
            }
          }}
        >
          <section className="my-auto max-h-[94dvh] w-full max-w-3xl space-y-4 overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900 sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-700">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  تفاصيل فاتورة الشراء
                </h2>
                <p className="dokkan-text-muted mt-1 text-xs">
                  الأصناف والاستلام والمدفوعات المسجلة
                </p>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setDetails(null)
                  setDetailsError('')
                }}
                className="dokkan-surface rounded-xl px-3 py-2 text-sm font-bold transition hover:opacity-80 disabled:opacity-50"
              >
                إغلاق
              </button>
            </div>

            {detailsLoading && (
              <p className="dokkan-text-muted py-10 text-center text-sm">
                جارٍ تحميل تفاصيل الفاتورة...
              </p>
            )}

            {detailsError && (
              <p
                role="alert"
                className="rounded-xl bg-red-50 p-4 text-sm font-bold text-red-700 dark:bg-red-950/40 dark:text-red-300"
              >
                {detailsError}
              </p>
            )}

            {details && (
              <>
                <div className="dokkan-panel-muted grid grid-cols-1 gap-3 rounded-xl p-4 sm:grid-cols-2">
                  <div>
                    <p className="dokkan-text-muted text-xs">
                      المورد
                    </p>
                    <p className="mt-1 font-bold">
                      {details.supplier?.name || 'بدون مورد'}
                    </p>
                    {details.supplier?.phone && (
                      <p className="dokkan-text-muted mt-1 text-xs">
                        {details.supplier.phone}
                      </p>
                    )}
                  </div>

                  <div>
                    <p className="dokkan-text-muted text-xs">
                      الفرع
                    </p>
                    <p className="mt-1 font-bold">
                      {details.branch?.name || '—'}
                    </p>
                  </div>

                  <div>
                    <p className="dokkan-text-muted text-xs">
                      تاريخ الفاتورة
                    </p>
                    <p className="mt-1 font-bold">
                      {new Date(
                        details.created_at
                      ).toLocaleString('ar-EG')}
                    </p>
                  </div>

                  <div>
                    <p className="dokkan-text-muted text-xs">
                      الحالة
                    </p>
                    <p className="mt-1 font-bold">
                      {purchaseStatus(details.status)}
                    </p>
                  </div>
                </div>

                <section>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-extrabold text-slate-800 dark:text-slate-100">
                      أصناف الفاتورة والاستلام
                    </h3>

                    {canReceiveDetails && (
                      <span className="rounded-full bg-green-50 px-3 py-1 text-xs font-bold text-green-700 dark:bg-green-950/40 dark:text-green-300">
                        حدد الكمية التي وصلت فعلياً
                      </span>
                    )}
                  </div>

                  <div className="space-y-2">
                    {(details.items || []).map((item) => {
                      const ordered = Number(item.quantity || 0)
                      const received = Number(
                        item.received_quantity || 0
                      )
                      const remaining = Math.max(
                        0,
                        ordered - received
                      )

                      return (
                        <article
                          key={item.id}
                          className="dokkan-surface rounded-xl p-3"
                        >
                          <p className="font-bold text-slate-800 dark:text-slate-100">
                            {item.variant?.product_name || 'منتج'}
                          </p>

                          <p className="dokkan-text-muted mt-1 text-xs">
                            المقاس: {item.variant?.size || '—'}
                            {' · '}
                            اللون: {item.variant?.color || '—'}
                            {' · '}
                            SKU: {item.variant?.sku || '—'}
                          </p>

                          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                            <p>
                              الكمية المطلوبة:{' '}
                              <strong>
                                {ordered.toLocaleString('ar-EG')}
                              </strong>
                            </p>

                            <p>
                              المستلم سابقاً:{' '}
                              <strong>
                                {received.toLocaleString('ar-EG')}
                              </strong>
                            </p>

                            <p>
                              المتبقي للاستلام:{' '}
                              <strong className="text-orange-600 dark:text-orange-400">
                                {remaining.toLocaleString('ar-EG')}
                              </strong>
                            </p>

                            <p>
                              تكلفة الوحدة:{' '}
                              <strong>
                                {money(Number(item.unit_cost || 0))}
                              </strong>
                            </p>

                            <p>
                              الخصم:{' '}
                              <strong>
                                {money(Number(item.discount || 0))}
                              </strong>
                            </p>
                          </div>

                          {canReceiveDetails && remaining > 0 && (
                            <label className="dokkan-label mt-4 block text-xs font-bold">
                              كمية الاستلام الحالية
                              <input
                                className="dokkan-input mt-2 w-full p-3 text-base"
                                type="number"
                                min="0"
                                max={remaining}
                                step="0.01"
                                value={
                                  receiptQuantities[item.id] ?? ''
                                }
                                disabled={busy || Boolean(receiptAttempt)}
                                onChange={(event) =>
                                  setReceiptQuantities((current) => ({
                                    ...current,
                                    [item.id]: event.target.value,
                                  }))
                                }
                                placeholder={`حتى ${remaining}`}
                              />
                              <span className="dokkan-text-muted mt-1 block font-normal">
                                اترك الحقل فارغاً إذا لم يصل هذا الصنف في الشحنة الحالية.
                              </span>
                            </label>
                          )}

                          {remaining <= 0 && (
                            <p className="mt-3 rounded-lg bg-green-50 p-2 text-xs font-bold text-green-700 dark:bg-green-950/30 dark:text-green-300">
                              تم استلام كامل كمية هذا الصنف.
                            </p>
                          )}
                        </article>
                      )
                    })}

                    {!details.items?.length && (
                      <p className="dokkan-panel-muted rounded-xl p-4 text-sm">
                        لا توجد أصناف مسجلة في هذه الفاتورة.
                      </p>
                    )}
                  </div>

                  {canReceiveDetails && (
                    <div className="mt-4 rounded-xl border border-green-200 bg-green-50 p-4 dark:border-green-900 dark:bg-green-950/20">
                      <p className="text-sm font-bold text-green-800 dark:text-green-300">
                        الاستلام الجزئي
                      </p>

                      <p className="mt-1 text-xs leading-6 text-green-700 dark:text-green-400">
                        أدخل الكميات التي وصلت فقط. سيتم تحديث المخزون ورصيد المورد بقيمة هذه الكميات دون تسجيل الكميات غير المستلمة.
                      </p>

                      {receiptAttempt && (
                        <p className="mt-2 text-xs font-bold text-orange-700 dark:text-orange-300">
                          توجد محاولة استلام محفوظة. أعد إرسال نفس المحاولة حتى لا يتكرر الاستلام.
                        </p>
                      )}

                      <button
                        type="button"
                        disabled={
                          busy ||
                          !details.items?.some(
                            (item) =>
                              Number(item.quantity || 0) -
                                Number(item.received_quantity || 0) >
                              0
                          )
                        }
                        onClick={receive}
                        className="mt-4 w-full rounded-xl bg-green-700 px-4 py-3 text-sm font-bold text-white transition hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {busy
                          ? 'جارٍ تسجيل الاستلام...'
                          : receiptAttempt
                            ? 'إعادة محاولة الاستلام بنفس الكميات'
                            : 'تأكيد استلام الكميات المحددة'}
                      </button>
                    </div>
                  )}
                </section>

                <section>
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h3 className="font-extrabold text-slate-800 dark:text-slate-100">
                      سجل الدفعات
                    </h3>

                    <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
                      {(details.payments || []).length} دفعة
                    </span>
                  </div>

                  <div className="space-y-2">
                    {(details.payments || []).map((payment) => (
                      <article
                        key={payment.id}
                        className="dokkan-surface flex flex-wrap items-center justify-between gap-3 rounded-xl p-3"
                      >
                        <div>
                          <p className="font-bold text-green-700 dark:text-green-400">
                            {money(Number(payment.amount || 0))}
                          </p>

                          <p className="dokkan-text-muted mt-1 text-xs">
                            {new Date(
                              payment.created_at
                            ).toLocaleString('ar-EG')}
                          </p>

                          <p className="dokkan-text-muted mt-1 text-xs">
                            طريقة الدفع:{' '}
                            {paymentMethodLabel(
                              payment.payment_method
                            )}
                          </p>

                          {payment.notes && (
                            <p className="dokkan-text-muted mt-1 text-xs">
                              {payment.notes}
                            </p>
                          )}
                        </div>
                      </article>
                    ))}

                    {!details.payments?.length && (
                      <p className="dokkan-panel-muted rounded-xl p-4 text-sm">
                        لا توجد دفعات مسجلة على هذه الفاتورة حتى الآن.
                      </p>
                    )}
                  </div>
                </section>

                <div className="dokkan-panel-muted grid grid-cols-1 gap-3 rounded-xl p-4 sm:grid-cols-3">
                  <div>
                    <p className="dokkan-text-muted text-xs">
                      الإجمالي
                    </p>
                    <p className="mt-1 font-extrabold">
                      {money(Number(details.total || 0))}
                    </p>
                  </div>

                  <div>
                    <p className="dokkan-text-muted text-xs">
                      المدفوع
                    </p>
                    <p className="mt-1 font-extrabold text-green-700 dark:text-green-400">
                      {money(Number(details.amount_paid || 0))}
                    </p>
                  </div>

                  <div>
                    <p className="dokkan-text-muted text-xs">
                      المتبقي
                    </p>
                    <p className="mt-1 font-extrabold text-orange-600 dark:text-orange-400">
                      {money(
                        Number(details.total || 0) -
                          Number(details.amount_paid || 0)
                      )}
                    </p>
                  </div>
                </div>

                {details.notes && (
                  <div className="dokkan-panel-muted rounded-xl p-3 text-sm">
                    ملاحظات الفاتورة: {details.notes}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </main>
  )
}