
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

type PaymentAttempt = {
  key: string
  amount: number
  paymentMethod?: string
  notes?: string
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
  })} ط¬.ظ…`
}

function paymentMethodLabel(method: string) {
  const labels: Record<string, string> = {
    cash: 'ظ†ظ‚ط¯ظٹ',
    card: 'ط¨ط·ط§ظ‚ط©',
    transfer: 'طھط­ظˆظٹظ„ ط¨ظ†ظƒظٹ',
  }

  return labels[method] || method
}

function purchaseStatus(status: string) {
  const labels: Record<string, string> = {
    pending: 'ط¨ط§ظ†طھط¸ط§ط± ط§ظ„ط§ط³طھظ„ط§ظ…',
    paid: 'ظ…ط¯ظپظˆط¹ط©',
    received: 'طھظ… ط§ظ„ط§ط³طھظ„ط§ظ… ط¨ط§ظ„ظƒط§ظ…ظ„',
    partially_received: 'ط§ط³طھظ„ط§ظ… ط¬ط²ط¦ظٹ',
    cancelled: 'ظ…ظ„ط؛ط§ط©',
  }

  return labels[status] || status
}

function statusStyle(status: string) {
  if (status === 'received') return 'bg-green-50 text-green-700'
  if (status === 'paid') return 'bg-blue-50 text-blue-700'
  if (status === 'cancelled') return 'bg-red-50 text-red-700'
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
    amount_paid: Number(row.amount_paid ?? row.paid_amount ?? 0),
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
        line.variant_id.length > 0 &&
        typeof line.quantity === 'number' &&
        Number.isFinite(line.quantity) &&
        line.quantity > 0 &&
        typeof line.unit_cost === 'number' &&
        Number.isFinite(line.unit_cost) &&
        line.unit_cost >= 0 &&
        typeof line.discount === 'number' &&
        Number.isFinite(line.discount) &&
        line.discount >= 0 &&
        line.discount <= line.quantity * line.unit_cost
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
        )) &&
      (candidate.notes === undefined ||
        typeof candidate.notes === 'string')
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
          item.purchase_item_id.length > 0 &&
          typeof item.quantity === 'number' &&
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

  const total = Number(
    purchase?.total_amount ?? purchase?.total ?? 0
  )
  const paid = Number(
    purchase?.paid_amount ?? purchase?.amount_paid ?? 0
  )

  return {
    purchase: {
      id: String(purchase?.id ?? ''),
      status: String(purchase?.status ?? 'pending'),
      total_amount: total,
      paid_amount: paid,
      remaining_amount: Number(
        purchase?.remaining_amount ?? Math.max(0, total - paid)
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
        item.product_name ?? item.variant?.product_name ?? null,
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

  const [purchases, setPurchases] = useState<Purchase[]>(
    () => initialPurchases.map(normalizePurchase)
  )

  // Keep the client list in sync with refreshed server data after
  // receiving goods or recording supplier payments.
  useEffect(() => {
    setPurchases(initialPurchases.map(normalizePurchase))
  }, [initialPurchases])

  const [branchId, setBranchId] = useState(
    catalog.branches[0]?.id ?? ''
  )
  const [supplierId, setSupplierId] = useState('')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<Line[]>([])

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const [purchaseAttempt, setPurchaseAttempt] =
    useState<PurchaseAttempt | null>(null)
  const [paymentAttempts, setPaymentAttempts] =
    useState<Record<string, PaymentAttempt>>({})
  const [receiptAttempts, setReceiptAttempts] =
    useState<Record<string, ReceiptAttempt>>({})

  const [details, setDetails] = useState<PurchaseDetails | null>(null)
  const [detailsLoading, setDetailsLoading] = useState(false)
  const [detailsError, setDetailsError] = useState('')

  const [receiptQuantities, setReceiptQuantities] =
    useState<Record<string, number>>({})
  const [paymentAmount, setPaymentAmount] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('cash')
  const [paymentNotes, setPaymentNotes] = useState('')
  const [busy, setBusy] = useState(false)

  const variants = useMemo(
    () =>
      catalog.products.flatMap((product) =>
        (product.dokkan_product_variants ?? []).map(
          (variant) => ({
            ...variant,
            productName: product.name,
          })
        )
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
        map.set(
          `${relation.product_variant_id}:${relation.supplier_id}`,
          cost
        )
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

  const getVariantCostForSupplier = (
    variantId: string,
    selectedSupplierId: string
  ) =>
    supplierCostMap.get(
      `${variantId}:${selectedSupplierId}`
    ) ?? 0

  const purchaseFormLocked = loading || !!purchaseAttempt

  const total = useMemo(
    () =>
      lines.reduce(
        (sum, line) =>
          sum +
          Math.max(
            0,
            line.quantity * line.unit_cost - line.discount
          ),
        0
      ),
    [lines]
  )

  const purchasesTotal = useMemo(
    () =>
      purchases.reduce(
        (sum, purchase) => sum + purchase.total,
        0
      ),
    [purchases]
  )

  const paidTotal = useMemo(
    () =>
      purchases.reduce(
        (sum, purchase) => sum + purchase.amount_paid,
        0
      ),
    [purchases]
  )

  const remainingTotal = Math.max(
    0,
    purchasesTotal - paidTotal
  )

  const filteredPurchases = useMemo(() => {
    const query = search.trim().toLowerCase()

    return purchases.filter((purchase) => {
      const matchesStatus =
        statusFilter === 'all' ||
        purchase.status === statusFilter

      const supplierName =
        purchase.supplier?.name?.toLowerCase() ?? ''

      const matchesSearch =
        !query ||
        purchase.id.toLowerCase().includes(query) ||
        supplierName.includes(query) ||
        (purchase.notes ?? '').toLowerCase().includes(query)

      return matchesStatus && matchesSearch
    })
  }, [purchases, search, statusFilter])

  const getSupplierName = (purchase: Purchase) =>
    purchase.supplier?.name ||
    catalog.suppliers.find(
      (supplier) => supplier.id === purchase.supplier_id
    )?.name ||
    'ظ…ظˆط±ط¯ ط؛ظٹط± ظ…ط­ط¯ط¯'

  const currentPurchase = details
    ? purchases.find((purchase) => purchase.id === details.purchase.id)
    : null

  const receiptAttempt = details
    ? receiptAttempts[details.purchase.id]
    : null

  const canReceiveDetails = Boolean(
    details &&
      details.items.some(
        (item) =>
          item.quantity -
            Number(item.received_quantity ?? 0) >
          0
      )
  )

  useEffect(() => {
    try {
      const storedPurchase = sessionStorage.getItem(
        PURCHASE_ATTEMPT_STORAGE_KEY(storeId)
      )

      if (storedPurchase) {
        const parsed = JSON.parse(storedPurchase)

        if (isValidPurchaseAttempt(parsed)) {
          setPurchaseAttempt(parsed)
          setMessage(
            'طھظˆط¬ط¯ ظ…ط­ط§ظˆظ„ط© ظپط§طھظˆط±ط© ط³ط§ط¨ظ‚ط© ظ„ظ… ظٹطھظ… طھط£ظƒظٹط¯ ظ†طھظٹط¬طھظ‡ط§. ظٹظ…ظƒظ†ظƒ ط¥ط¹ط§ط¯ط© ط§ظ„ظ…ط­ط§ظˆظ„ط© ط¨ط£ظ…ط§ظ†.'
          )
        }
      }

      const storedPayments = sessionStorage.getItem(
        PAYMENT_ATTEMPTS_STORAGE_KEY(storeId)
      )

      if (storedPayments) {
        const parsed = JSON.parse(storedPayments)

        if (isValidPaymentAttempts(parsed)) {
          setPaymentAttempts(parsed)
        }
      }

      const storedReceipts = sessionStorage.getItem(
        RECEIPT_ATTEMPTS_STORAGE_KEY(storeId)
      )

      if (storedReceipts) {
        const parsed = JSON.parse(storedReceipts)

        if (isValidReceiptAttempts(parsed)) {
          setReceiptAttempts(parsed)
        }
      }
    } catch {
      setError(
        'طھط¹ط°ط± ط§ط³طھط¹ط§ط¯ط© ط¨ط¹ط¶ ط§ظ„ط¹ظ…ظ„ظٹط§طھ ط§ظ„ط³ط§ط¨ظ‚ط© ظ…ظ† ط§ظ„ط¬ظ„ط³ط© ط§ظ„ط­ط§ظ„ظٹط©.'
      )
    }
  }, [storeId])

  const savePurchaseAttempt = (
    attempt: PurchaseAttempt | null
  ) => {
    if (attempt) {
      sessionStorage.setItem(
        PURCHASE_ATTEMPT_STORAGE_KEY(storeId),
        JSON.stringify(attempt)
      )
    } else {
      sessionStorage.removeItem(
        PURCHASE_ATTEMPT_STORAGE_KEY(storeId)
      )
    }

    setPurchaseAttempt(attempt)
  }

  const savePaymentAttempts = (
    next: Record<string, PaymentAttempt>
  ) => {
    sessionStorage.setItem(
      PAYMENT_ATTEMPTS_STORAGE_KEY(storeId),
      JSON.stringify(next)
    )
    setPaymentAttempts(next)
  }

  const saveReceiptAttempts = (
    next: Record<string, ReceiptAttempt>
  ) => {
    sessionStorage.setItem(
      RECEIPT_ATTEMPTS_STORAGE_KEY(storeId),
      JSON.stringify(next)
    )
    setReceiptAttempts(next)
  }

  const changeSupplier = (nextSupplierId: string) => {
    if (purchaseFormLocked) return

    setSupplierId(nextSupplierId)
    setMessage('')
    setError('')

    if (!nextSupplierId) {
      setLines([])
      return
    }

    const allowed = new Set(
      variants
        .filter((variant) =>
          supplierCostMap.has(
            `${variant.id}:${nextSupplierId}`
          )
        )
        .map((variant) => variant.id)
    )

    setLines((current) =>
      current
        .filter((line) => allowed.has(line.variant_id))
        .map((line) => ({
          ...line,
          unit_cost: getVariantCostForSupplier(
            line.variant_id,
            nextSupplierId
          ),
        }))
    )
  }

  const addLine = () => {
    if (purchaseFormLocked) return

    if (!supplierId) {
      setError('ط§ط®طھط± ط§ظ„ظ…ظˆط±ط¯ ط£ظˆظ„ظ‹ط§.')
      return
    }

    if (supplierVariants.length === 0) {
      setError(
        'ظ„ط§ طھظˆط¬ط¯ ظ…ظ†طھط¬ط§طھ ظ…ط±طھط¨ط·ط© ط¨ظ‡ط°ط§ ط§ظ„ظ…ظˆط±ط¯. ط§ط±ط¨ط· ط§ظ„ظ…ظ†طھط¬ط§طھ ط¨ظ‡ ظ…ظ† ظ‚ط³ظ… ط§ظ„ظ…ظ†طھط¬ط§طھ ط«ظ… ط§ظ„ظ…ظˆط±ط¯ظٹظ†.'
      )
      return
    }

    const firstVariant = supplierVariants[0]

    setError('')
    setLines((current) => [
      ...current,
      {
        variant_id: firstVariant.id,
        quantity: 1,
        unit_cost: getVariantCostForSupplier(
          firstVariant.id,
          supplierId
        ),
        discount: 0,
      },
    ])
  }

  const removeLine = (index: number) => {
    if (purchaseFormLocked) return

    setLines((current) =>
      current.filter((_, i) => i !== index)
    )
  }

  const changeVariant = (
    index: number,
    variantId: string
  ) => {
    if (purchaseFormLocked) return

    const variant = supplierVariants.find(
      (item) => item.id === variantId
    )

    if (!variant) {
      setError('ط§ظ„طµظ†ظپ ط§ظ„ظ…ط­ط¯ط¯ ط؛ظٹط± ظ…ط±طھط¨ط· ط¨ط§ظ„ظ…ظˆط±ط¯ ط§ظ„ظ…ط®طھط§ط±.')
      return
    }

    setError('')
    setLines((current) =>
      current.map((line, i) =>
        i === index
          ? {
              ...line,
              variant_id: variantId,
              unit_cost: getVariantCostForSupplier(
                variantId,
                supplierId
              ),
            }
          : line
      )
    )
  }

  const updateLine = (
    index: number,
    field: 'quantity' | 'unit_cost' | 'discount',
    value: number
  ) => {
    if (purchaseFormLocked) return

    setLines((current) =>
      current.map((line, i) =>
        i === index ? { ...line, [field]: value } : line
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
      if (!branchId) {
        setError('ط§ط®طھط± ط§ظ„ظپط±ط¹ ط£ظˆظ„ظ‹ط§.')
        return
      }

      if (!supplierId) {
        setError('ط§ط®طھط± ط§ظ„ظ…ظˆط±ط¯ ط£ظˆظ„ظ‹ط§.')
        return
      }

      if (lines.length === 0) {
        setError('ط£ط¶ظپ طµظ†ظپظ‹ط§ ظˆط§ط­ط¯ظ‹ط§ ط¹ظ„ظ‰ ط§ظ„ط£ظ‚ظ„.')
        return
      }

      const allowedIds = new Set(
        supplierVariants.map((variant) => variant.id)
      )

      for (const line of lines) {
        if (!allowedIds.has(line.variant_id)) {
          setError(
            'طھظˆط¬ط¯ ط£طµظ†ط§ظپ ط؛ظٹط± ظ…ط±طھط¨ط·ط© ط¨ط§ظ„ظ…ظˆط±ط¯ ط§ظ„ظ…ط®طھط§ط±. ط±ط§ط¬ط¹ ط£طµظ†ط§ظپ ط§ظ„ظپط§طھظˆط±ط©.'
          )
          return
        }

        if (
          !Number.isFinite(line.quantity) ||
          line.quantity <= 0
        ) {
          setError('ظٹط¬ط¨ ط£ظ† طھظƒظˆظ† ظƒظ…ظٹط© ظƒظ„ طµظ†ظپ ط£ظƒط¨ط± ظ…ظ† طµظپط±.')
          return
        }

        if (
          !Number.isFinite(line.unit_cost) ||
          line.unit_cost < 0
        ) {
          setError('ط±ط§ط¬ط¹ طھظƒظ„ظپط© ط§ظ„ظˆط­ط¯ط© ظپظٹ ط¬ظ…ظٹط¹ ط§ظ„ط£طµظ†ط§ظپ.')
          return
        }

        if (
          !Number.isFinite(line.discount) ||
          line.discount < 0 ||
          line.discount > line.quantity * line.unit_cost
        ) {
          setError(
            'ط§ظ„ط®طµظ… ط؛ظٹط± طµط­ظٹط­. ظٹط¬ط¨ ط£ظ„ط§ ظٹطھط¬ط§ظˆط² ط¥ط¬ظ…ط§ظ„ظٹ ط§ظ„طµظ†ظپ.'
          )
          return
        }
      }

      const input: PurchaseInput = {
        branchId,
        supplierId,
        notes: notes.trim(),
        items: lines.map((line) => ({
          variant_id: line.variant_id,
          quantity: line.quantity,
          unit_cost: line.unit_cost,
          discount: line.discount,
        })),
      }

      const calculatedTotal = input.items.reduce(
        (sum, line) =>
          sum +
          line.quantity * line.unit_cost -
          line.discount,
        0
      )

      attempt = {
        key: crypto.randomUUID(),
        input,
        total: calculatedTotal,
      }

      savePurchaseAttempt(attempt)
    }

    setLoading(true)

    try {
      const purchaseId = await createPurchase(
        storeId,
        attempt.input,
        attempt.key
      )

      if (!purchaseId) {
        throw new Error('ظ„ظ… ظٹطھظ… ط¥ط±ط¬ط§ط¹ ط±ظ‚ظ… ط§ظ„ظپط§طھظˆط±ط©.')
      }

      setPurchases((current) => [
        normalizePurchase({
          id: purchaseId,
          status: 'pending',
          total: attempt!.total,
          amount_paid: 0,
          notes: attempt!.input.notes,
          created_at: new Date().toISOString(),
          supplier_id: attempt!.input.supplierId,
          supplier: catalog.suppliers.find(
            (supplier) =>
              supplier.id === attempt!.input.supplierId
          ),
        }),
        ...current,
      ])

      savePurchaseAttempt(null)
      setLines([])
      setSupplierId('')
      setNotes('')
      setMessage('طھظ… ط¥ظ†ط´ط§ط، ظپط§طھظˆط±ط© ط§ظ„ظ…ط´طھط±ظٹط§طھ ط¨ظ†ط¬ط§ط­.')
      router.refresh()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'طھط¹ط°ط± ط¥ظ†ط´ط§ط، ظپط§طھظˆط±ط© ط§ظ„ظ…ط´طھط±ظٹط§طھ.'
      )
    } finally {
      setLoading(false)
    }
  }

  const openDetails = async (purchaseId: string) => {
    setDetailsLoading(true)
    setDetailsError('')
    setDetails(null)
    setReceiptQuantities({})
    setError('')

    try {
      const result = await getPurchaseDetailsAction(purchaseId)

      if (!result) {
        throw new Error('ظ„ظ… ظٹطھظ… ط§ظ„ط¹ط«ظˆط± ط¹ظ„ظ‰ طھظپط§طµظٹظ„ ط§ظ„ظپط§طھظˆط±ط©.')
      }

      const normalized = normalizePurchaseDetails(result)

      if (!normalized.purchase.id) {
        throw new Error('ط¨ظٹط§ظ†ط§طھ ط§ظ„ظپط§طھظˆط±ط© ط§ظ„ظ…ط³طھط±ط¬ط¹ط© ط؛ظٹط± ظ…ظƒطھظ…ظ„ط©.')
      }

      setDetails(normalized)

      const quantities: Record<string, number> = {}

      for (const item of normalized.items) {
        quantities[item.id] = Math.max(
          0,
          item.quantity - Number(item.received_quantity ?? 0)
        )
      }

      setReceiptQuantities(quantities)
    } catch (err) {
      setDetailsError(
        err instanceof Error
          ? err.message
          : 'طھط¹ط°ط± طھط­ظ…ظٹظ„ طھظپط§طµظٹظ„ ط§ظ„ظپط§طھظˆط±ط©.'
      )
    } finally {
      setDetailsLoading(false)
    }
  }

  const closeDetails = () => {
    if (busy) return

    setDetails(null)
    setDetailsError('')
    setReceiptQuantities({})
    setPaymentAmount('')
    setPaymentMethod('cash')
    setPaymentNotes('')
  }

  const updateReceiptQuantity = (
    itemId: string,
    value: number
  ) => {
    if (!Number.isFinite(value) || value < 0) return

    setReceiptQuantities((current) => ({
      ...current,
      [itemId]: value,
    }))
  }

  const receive = async () => {
    if (busy || !details) return

    const purchaseId = details.purchase.id

    const items = details.items
      .map((item) => ({
        purchase_item_id: item.id,
        quantity: Number(receiptQuantities[item.id] ?? 0),
      }))
      .filter((item) => item.quantity > 0)

    if (items.length === 0) {
      setError('ط£ط¯ط®ظ„ ظƒظ…ظٹط© ط§ط³طھظ„ط§ظ… ظˆط§ط­ط¯ط© ط¹ظ„ظ‰ ط§ظ„ط£ظ‚ظ„.')
      return
    }

    for (const receiptItem of items) {
      const sourceItem = details.items.find(
        (item) => item.id === receiptItem.purchase_item_id
      )

      if (!sourceItem) {
        setError('طھط¹ط°ط± ط§ظ„طھط­ظ‚ظ‚ ظ…ظ† ط£ط­ط¯ ط£طµظ†ط§ظپ ط§ظ„ظپط§طھظˆط±ط©.')
        return
      }

      const remaining = Math.max(
        0,
        sourceItem.quantity -
          Number(sourceItem.received_quantity ?? 0)
      )

      if (receiptItem.quantity > remaining) {
        setError(
          'ظƒظ…ظٹط© ط§ظ„ط§ط³طھظ„ط§ظ… ظ„ط§ ظٹظ…ظƒظ† ط£ظ† طھطھط¬ط§ظˆط² ط§ظ„ظƒظ…ظٹط© ط§ظ„ظ…طھط¨ظ‚ظٹط©.'
        )
        return
      }
    }

    let attempt = receiptAttempts[purchaseId]

    if (!attempt) {
      attempt = {
        key: crypto.randomUUID(),
        items,
      }

      saveReceiptAttempts({
        ...receiptAttempts,
        [purchaseId]: attempt,
      })
    }

    setBusy(true)
    setError('')
    setMessage('')

    try {
      await receivePurchase(
        storeId,
        purchaseId,
        attempt.items,
        attempt.key
      )

      const next = { ...receiptAttempts }
      delete next[purchaseId]
      saveReceiptAttempts(next)

      setMessage('طھظ… طھط³ط¬ظٹظ„ ط§ط³طھظ„ط§ظ… ط§ظ„ظƒظ…ظٹط§طھ ط¨ظ†ط¬ط§ط­.')

      await openDetails(purchaseId)
      router.refresh()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'طھط¹ط°ط± طھط³ط¬ظٹظ„ ط§ط³طھظ„ط§ظ… ط§ظ„ظ…ط´طھط±ظٹط§طھ.'
      )
    } finally {
      setBusy(false)
    }
  }

  const pay = async (purchase: Purchase) => {
    if (busy) return

    // Reuse a persisted attempt before reading editable form values.
    // This keeps retries idempotent even after a reload or a cleared form.
    let attempt = paymentAttempts[purchase.id]

    const amount = attempt?.amount ?? Number(paymentAmount)
    const method = attempt?.paymentMethod ?? paymentMethod
    const notesForAttempt = attempt?.notes ?? paymentNotes.trim()

    if (!Number.isFinite(amount) || amount <= 0) {
      setError('ط£ط¯ط®ظ„ ظ…ط¨ظ„ط؛ ط¯ظپط¹ط© طµط­ظٹط­ظ‹ط§ ط£ظƒط¨ط± ظ…ظ† طµظپط±.')
      return
    }

    if (!attempt) {
      const remaining = Math.max(
        0,
        purchase.total - purchase.amount_paid
      )

      if (amount > remaining) {
        setError(
          'ظ‚ظٹظ…ط© ط§ظ„ط¯ظپط¹ط© ط£ظƒط¨ط± ظ…ظ† ط§ظ„ظ…ط¨ظ„ط؛ ط§ظ„ظ…طھط¨ظ‚ظٹ ط¹ظ„ظ‰ ط§ظ„ظپط§طھظˆط±ط©.'
        )
        return
      }
    }

    if (!['cash', 'card', 'transfer'].includes(method)) {
      setError('ط·ط±ظٹظ‚ط© ط§ظ„ط¯ظپط¹ ط§ظ„ظ…ط­ط¯ط¯ط© ط؛ظٹط± طµط­ظٹط­ط©.')
      return
    }

    if (!attempt) {
      attempt = {
        key: crypto.randomUUID(),
        amount,
        paymentMethod: method,
        notes: notesForAttempt,
      }

      savePaymentAttempts({
        ...paymentAttempts,
        [purchase.id]: attempt,
      })
    }

    setBusy(true)
    setError('')
    setMessage('')

    try {
      const result = await recordSupplierPayment(
        storeId,
        purchase.id,
        attempt.amount,
        attempt.paymentMethod || 'cash',
        attempt.notes ?? '',
        attempt.key
      )

      if (result && result.ok === false) {
        throw new Error(
          result.message || 'طھط¹ط°ط± طھط³ط¬ظٹظ„ ط¯ظپط¹ط© ط§ظ„ظ…ظˆط±ط¯.'
        )
      }

      const next = { ...paymentAttempts }
      delete next[purchase.id]
      savePaymentAttempts(next)

      setPaymentAmount('')
      setPaymentMethod('cash')
      setPaymentNotes('')

      setMessage('طھظ… طھط³ط¬ظٹظ„ ط¯ظپط¹ط© ط§ظ„ظ…ظˆط±ط¯ ط¨ظ†ط¬ط§ط­.')

      if (details?.purchase.id === purchase.id) {
        await openDetails(purchase.id)
      }

      router.refresh()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'طھط¹ط°ط± طھط³ط¬ظٹظ„ ط¯ظپط¹ط© ط§ظ„ظ…ظˆط±ط¯.'
      )
    } finally {
      setBusy(false)
    }
  }

  const renderPurchaseActions = (purchase: Purchase) => (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        onClick={() => void openDetails(purchase.id)}
        className="rounded-lg border border-teal-700 px-3 py-2 text-sm font-medium text-teal-800 transition hover:bg-teal-50"
      >
        ط¹ط±ط¶ ط§ظ„طھظپط§طµظٹظ„ ظˆط§ظ„ط§ط³طھظ„ط§ظ…
      </button>
    </div>
  )

  const renderPaymentControls = (purchase: Purchase) => {
    const remaining = Math.max(
      0,
      purchase.total - purchase.amount_paid
    )

    if (remaining <= 0) {
      return (
        <p className="text-sm font-medium text-green-700">
          طھظ… ط³ط¯ط§ط¯ ظ‚ظٹظ…ط© ط§ظ„ظپط§طھظˆط±ط© ط¨ط§ظ„ظƒط§ظ…ظ„.
        </p>
      )
    }

    const existingAttempt = paymentAttempts[purchase.id]

    return (
      <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-slate-600">
            ط§ظ„ظ…ط¨ظ„ط؛ ط§ظ„ظ…طھط¨ظ‚ظٹ
          </span>
          <strong className="text-slate-900">
            {money(remaining)}
          </strong>
        </div>

        {existingAttempt && (
          <p className="text-xs text-amber-700">
            طھظˆط¬ط¯ ظ…ط­ط§ظˆظ„ط© ط¯ظپط¹ ط³ط§ط¨ظ‚ط© ظ„ظ… ظٹطھظ… طھط£ظƒظٹط¯ ظ†طھظٹط¬طھظ‡ط§. ط³طھطھظ… ط¥ط¹ط§ط¯ط© ظ†ظپط³ ط§ظ„ط¹ظ…ظ„ظٹط©.
          </p>
        )}

        <label className="block space-y-1">
          <span className="text-sm text-slate-700">
            ظ…ط¨ظ„ط؛ ط§ظ„ط¯ظپط¹ط©
          </span>
          <input
            type="number"
            min="0.01"
            step="0.01"
            max={remaining}
            value={
              existingAttempt
                ? existingAttempt.amount
                : paymentAmount
            }
            disabled={busy || !!existingAttempt}
            onChange={(event) =>
              setPaymentAmount(event.target.value)
            }
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-teal-600"
            placeholder="ط£ط¯ط®ظ„ ظ…ط¨ظ„ط؛ ط§ظ„ط¯ظپط¹ط©"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-sm text-slate-700">
            ط·ط±ظٹظ‚ط© ط§ظ„ط¯ظپط¹
          </span>
          <select
            value={
              existingAttempt
                ? existingAttempt.paymentMethod || 'cash'
                : paymentMethod
            }
            disabled={busy || !!existingAttempt}
            onChange={(event) =>
              setPaymentMethod(event.target.value)
            }
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-teal-600"
          >
            <option value="cash">ظ†ظ‚ط¯ظٹ</option>
            <option value="card">ط¨ط·ط§ظ‚ط©</option>
            <option value="transfer">طھط­ظˆظٹظ„ ط¨ظ†ظƒظٹ</option>
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-sm text-slate-700">
            ظ…ظ„ط§ط­ط¸ط§طھ ط§ظ„ط¯ظپط¹ط©
          </span>
          <input
            type="text"
            value={paymentNotes}
            disabled={busy || !!existingAttempt}
            onChange={(event) =>
              setPaymentNotes(event.target.value)
            }
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-teal-600"
            placeholder="ط§ط®طھظٹط§ط±ظٹ"
          />
        </label>

        <button
          type="button"
          onClick={() => void pay(purchase)}
          disabled={busy}
          className="w-full rounded-lg bg-teal-700 px-4 py-2.5 font-medium text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy
            ? 'ط¬ط§ط±ظچ طھط³ط¬ظٹظ„ ط§ظ„ط¯ظپط¹ط©...'
            : existingAttempt
              ? 'ط¥ط¹ط§ط¯ط© ظ…ط­ط§ظˆظ„ط© طھط³ط¬ظٹظ„ ط§ظ„ط¯ظپط¹ط©'
              : 'طھط³ط¬ظٹظ„ ط¯ظپط¹ط© ط§ظ„ظ…ظˆط±ط¯'}
        </button>
      </div>
    )
  }

  return (
    <main
      dir="rtl"
      className="min-h-screen space-y-6 bg-slate-50 p-4 text-slate-800 md:p-6"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            ظ…ط´طھط±ظٹط§طھ ط§ظ„ظ…ظˆط±ط¯ظٹظ†
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            ط¥ط¯ط§ط±ط© ظپظˆط§طھظٹط± ط§ظ„طھظˆط±ظٹط¯ ظˆط§ظ„ط§ط³طھظ„ط§ظ… ظˆظ…ط¯ظپظˆط¹ط§طھ ط§ظ„ظ…ظˆط±ط¯ظٹظ†.
          </p>
        </div>

        <button
          type="button"
          onClick={() => router.refresh()}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-100"
        >
          طھط­ط¯ظٹط« ط§ظ„ط¨ظٹط§ظ†ط§طھ
        </button>
      </header>

      {(error || message) && (
        <div
          role="status"
          className={`rounded-xl border p-3 text-sm ${
            error
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-green-200 bg-green-50 text-green-700'
          }`}
        >
          {error || message}
        </div>
      )}

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-sm text-slate-500">
            ط¥ط¬ظ…ط§ظ„ظٹ ط§ظ„ظ…ط´طھط±ظٹط§طھ
          </p>
          <p className="mt-2 text-xl font-bold text-slate-900">
            {money(purchasesTotal)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-sm text-slate-500">
            ط¥ط¬ظ…ط§ظ„ظٹ ط§ظ„ظ…ط¯ظپظˆط¹
          </p>
          <p className="mt-2 text-xl font-bold text-green-700">
            {money(paidTotal)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-sm text-slate-500">
            ط¥ط¬ظ…ط§ظ„ظٹ ط§ظ„ظ…طھط¨ظ‚ظٹ
          </p>
          <p className="mt-2 text-xl font-bold text-orange-700">
            {money(remainingTotal)}
          </p>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:p-6">
        <div className="mb-5">
          <h2 className="text-lg font-bold text-slate-900">
            ط¥ظ†ط´ط§ط، ظپط§طھظˆط±ط© ظ…ط´طھط±ظٹط§طھ
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            ط§ط®طھط± ط§ظ„ظ…ظˆط±ط¯ ظ„ط¹ط±ط¶ ط§ظ„ط£طµظ†ط§ظپ ط§ظ„ظ…ط±طھط¨ط·ط© ط¨ظ‡ ظˆطھظƒظ„ظپط© ط§ظ„طھظˆط±ظٹط¯ ط§ظ„ط®ط§طµط© ط¨ظ‡.
          </p>
        </div>

        <form onSubmit={submit} className="space-y-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-sm font-medium text-slate-700">
                ط§ظ„ظپط±ط¹
              </span>
              <select
                value={branchId}
                onChange={(event) =>
                  setBranchId(event.target.value)
                }
                disabled={purchaseFormLocked}
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 outline-none focus:border-teal-600 disabled:bg-slate-100"
              >
                <option value="">ط§ط®طھط± ط§ظ„ظپط±ط¹</option>
                {catalog.branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-sm font-medium text-slate-700">
                ط§ظ„ظ…ظˆط±ط¯
              </span>
              <select
                value={supplierId}
                onChange={(event) =>
                  changeSupplier(event.target.value)
                }
                disabled={purchaseFormLocked}
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 outline-none focus:border-teal-600 disabled:bg-slate-100"
              >
                <option value="">ط§ط®طھط± ط§ظ„ظ…ظˆط±ط¯</option>
                {catalog.suppliers.map((supplier) => (
                  <option
                    key={supplier.id}
                    value={supplier.id}
                  >
                    {supplier.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {!supplierId ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600">
              ط§ط®طھط± ط§ظ„ظ…ظˆط±ط¯ ط£ظˆظ„ظ‹ط§ ظ„ط¹ط±ط¶ ط§ظ„ظ…ظ†طھط¬ط§طھ ط§ظ„ظ…ط±طھط¨ط·ط© ط¨ظ‡.
            </div>
          ) : supplierVariants.length === 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
              ظ„ط§ طھظˆط¬ط¯ ظ…ظ†طھط¬ط§طھ ظ…ط±طھط¨ط·ط© ط¨ظ‡ط°ط§ ط§ظ„ظ…ظˆط±ط¯. ط§ط±ط¨ط· ط§ظ„ظ…ظ†طھط¬ط§طھ ط¨ظ‡ ظ…ظ† ظ‚ط³ظ… ط§ظ„ظ…ظ†طھط¬ط§طھ ط«ظ… ط§ظ„ظ…ظˆط±ط¯ظٹظ†.
            </div>
          ) : (
            <div className="rounded-xl border border-teal-100 bg-teal-50 p-3 text-sm text-teal-800">
              ط§ظ„ط£طµظ†ط§ظپ ط§ظ„ظ…طھط§ط­ط© ظ„ظ‡ط°ط§ ط§ظ„ظ…ظˆط±ط¯: {supplierVariants.length}
              <p className="mt-1 text-xs text-teal-700">
                طھظƒظ„ظپط© ط§ظ„ظˆط­ط¯ط© طھظڈط­ظ…ظ‘ظ„ ظ…ظ† ط³ط¬ظ„ ط§ظ„ظ…ظˆط±ط¯طŒ ظˆظٹظ…ظƒظ† طھط¹ط¯ظٹظ„ظ‡ط§ ظ„طھط³ط¬ظٹظ„ طھظƒظ„ظپط© ط§ظ„ظپط§طھظˆط±ط© ط§ظ„ظپط¹ظ„ظٹط©.
              </p>
            </div>
          )}

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-slate-900">
                ط£طµظ†ط§ظپ ط§ظ„ظپط§طھظˆط±ط©
              </h3>

              <button
                type="button"
                onClick={addLine}
                disabled={
                  purchaseFormLocked ||
                  !supplierId ||
                  supplierVariants.length === 0
                }
                className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                + ط¥ط¶ط§ظپط© طµظ†ظپ
              </button>
            </div>

            {lines.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
                {supplierId && supplierVariants.length > 0
                  ? 'ظ„ط§ طھظˆط¬ط¯ ط£طµظ†ط§ظپ ظ…ط¶ط§ظپط© ط¨ط¹ط¯. ط§ط¶ط؛ط· ط¥ط¶ط§ظپط© طµظ†ظپ.'
                  : 'ط§ط®طھط± ظ…ظˆط±ط¯ظ‹ط§ ظ…ط±طھط¨ط·ظ‹ط§ ط¨ظ…ظ†طھط¬ط§طھ ط£ظˆظ„ظ‹ط§.'}
              </div>
            ) : (
              <div className="space-y-3">
                {lines.map((line, index) => {
                  const selectedVariant =
                    supplierVariants.find(
                      (variant) =>
                        variant.id === line.variant_id
                    )

                  return (
                    <div
                      key={`${line.variant_id}-${index}`}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3"
                    >
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800">
                          ط§ظ„طµظ†ظپ {index + 1}
                        </span>

                        <button
                          type="button"
                          onClick={() => removeLine(index)}
                          disabled={purchaseFormLocked}
                          className="rounded-lg px-3 py-1.5 text-sm text-red-600 hover:bg-red-50 disabled:opacity-40"
                        >
                          ط­ط°ظپ
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        <label className="block space-y-1 md:col-span-2">
                          <span className="text-sm text-slate-600">
                            ط§ظ„ظ…ظ†طھط¬ ظˆط§ظ„ظ…طھط؛ظٹط±
                          </span>

                          <select
                            value={line.variant_id}
                            onChange={(event) =>
                              changeVariant(
                                index,
                                event.target.value
                              )
                            }
                            disabled={purchaseFormLocked}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-teal-600 disabled:bg-slate-100"
                          >
                            {supplierVariants.map((variant) => (
                              <option
                                key={variant.id}
                                value={variant.id}
                              >
                                {variant.productName}
                                {' â€” '}
                                {[
                                  variant.size,
                                  variant.color,
                                  variant.sku,
                                ]
                                  .filter(Boolean)
                                  .join(' / ') ||
                                  'ظ…طھط؛ظٹط± ط¨ط¯ظˆظ† ظˆطµظپ'}
                              </option>
                            ))}
                          </select>
                        </label>

                        {selectedVariant && (
                          <div className="text-xs text-slate-500 md:col-span-2">
                            {selectedVariant.sku
                              ? `SKU: ${selectedVariant.sku}`
                              : 'ظ„ط§ ظٹظˆط¬ط¯ SKU'}
                          </div>
                        )}

                        <label className="block space-y-1">
                          <span className="text-sm text-slate-600">
                            ط§ظ„ظƒظ…ظٹط©
                          </span>
                          <input
                            type="number"
                            min="0.001"
                            step="0.001"
                            value={line.quantity}
                            disabled={purchaseFormLocked}
                            onChange={(event) =>
                              updateLine(
                                index,
                                'quantity',
                                Number(event.target.value)
                              )
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-teal-600 disabled:bg-slate-100"
                          />
                        </label>

                        <label className="block space-y-1">
                          <span className="text-sm text-slate-600">
                            طھظƒظ„ظپط© ط§ظ„ظˆط­ط¯ط© (ط¬.ظ…)
                          </span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={line.unit_cost}
                            disabled={purchaseFormLocked}
                            onChange={(event) =>
                              updateLine(
                                index,
                                'unit_cost',
                                Number(event.target.value)
                              )
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-teal-600 disabled:bg-slate-100"
                          />
                        </label>

                        <label className="block space-y-1">
                          <span className="text-sm text-slate-600">
                            ط§ظ„ط®طµظ… (ط¬.ظ…)
                          </span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={line.discount}
                            disabled={purchaseFormLocked}
                            onChange={(event) =>
                              updateLine(
                                index,
                                'discount',
                                Number(event.target.value)
                              )
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-teal-600 disabled:bg-slate-100"
                          />
                        </label>

                        <div className="flex items-end justify-between rounded-lg bg-white p-3 md:col-span-2">
                          <span className="text-sm text-slate-600">
                            ط¥ط¬ظ…ط§ظ„ظٹ ط§ظ„طµظ†ظپ
                          </span>
                          <strong className="text-slate-900">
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
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <label className="block space-y-1">
            <span className="text-sm font-medium text-slate-700">
              ظ…ظ„ط§ط­ط¸ط§طھ ط§ظ„ظپط§طھظˆط±ط©
            </span>
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              disabled={purchaseFormLocked}
              rows={3}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-teal-600 disabled:bg-slate-100"
              placeholder="ظ…ظ„ط§ط­ط¸ط§طھ ط§ط®طھظٹط§ط±ظٹط©..."
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-100 bg-teal-50 p-4">
            <span className="font-semibold text-teal-900">
              ط¥ط¬ظ…ط§ظ„ظٹ ط§ظ„ظپط§طھظˆط±ط©
            </span>
            <strong className="text-xl text-teal-900">
              {money(total)}
            </strong>
          </div>

          {purchaseAttempt && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              طھظˆط¬ط¯ ظپط§طھظˆط±ط© ظ‚ظٹط¯ ط¥ط¹ط§ط¯ط© ط§ظ„ظ…ط­ط§ظˆظ„ط©. ط³ظٹطھظ… ط¥ط±ط³ط§ظ„ ظ†ظپط³ ط§ظ„ط¨ظٹط§ظ†ط§طھ ط¨ظ†ظپط³ ظ…ظپطھط§ط­ ط§ظ„ط¹ظ…ظ„ظٹط© ظ„ظ…ظ†ط¹ طھظƒط±ط§ط± ط§ظ„ظپط§طھظˆط±ط©.
            </div>
          )}

          <button
            type="submit"
            disabled={
              loading ||
              (!purchaseAttempt && lines.length === 0)
            }
            className="w-full rounded-xl bg-teal-700 px-5 py-3 font-bold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading
              ? 'ط¬ط§ط±ظچ ط­ظپط¸ ط§ظ„ظپط§طھظˆط±ط©...'
              : purchaseAttempt
                ? 'ط¥ط¹ط§ط¯ط© ظ…ط­ط§ظˆظ„ط© ط¥ظ†ط´ط§ط، ط§ظ„ظپط§طھظˆط±ط©'
                : 'ط­ظپط¸ ظپط§طھظˆط±ط© ط§ظ„ظ…ط´طھط±ظٹط§طھ'}
          </button>
        </form>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              ظپظˆط§طھظٹط± ط§ظ„ظ…ط´طھط±ظٹط§طھ
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              ظ…طھط§ط¨ط¹ط© ط§ظ„ظپظˆط§طھظٹط± ظˆط§ظ„ظ…ط¯ظپظˆط¹ط§طھ ظˆط­ط§ظ„ط© ط§ظ„ط§ط³طھظ„ط§ظ….
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-semibold text-slate-600">
            {filteredPurchases.length} ظپط§طھظˆط±ط©
          </span>
        </div>

        <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-[1fr_220px]">
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="ط§ط¨ط­ط« ط¨ط±ظ‚ظ… ط§ظ„ظپط§طھظˆط±ط© ط£ظˆ ط§ط³ظ… ط§ظ„ظ…ظˆط±ط¯..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 outline-none focus:border-teal-600"
          />

          <select
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(event.target.value)
            }
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 outline-none focus:border-teal-600"
          >
            <option value="all">ظƒظ„ ط§ظ„ط­ط§ظ„ط§طھ</option>
            <option value="pending">ط¨ط§ظ†طھط¸ط§ط± ط§ظ„ط§ط³طھظ„ط§ظ…</option>
            <option value="partially_received">ط§ط³طھظ„ط§ظ… ط¬ط²ط¦ظٹ</option>
            <option value="received">طھظ… ط§ظ„ط§ط³طھظ„ط§ظ… ط¨ط§ظ„ظƒط§ظ…ظ„</option>
            <option value="paid">ظ…ط¯ظپظˆط¹ط©</option>
            <option value="cancelled">ظ…ظ„ط؛ط§ط©</option>
          </select>
        </div>

        <div className="hidden overflow-x-auto rounded-xl border border-slate-200 md:block">
          <table className="w-full min-w-[850px] text-right text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3">ط±ظ‚ظ… ط§ظ„ظپط§طھظˆط±ط©</th>
                <th className="px-4 py-3">ط§ظ„ظ…ظˆط±ط¯</th>
                <th className="px-4 py-3">ط§ظ„طھط§ط±ظٹط®</th>
                <th className="px-4 py-3">ط§ظ„ط¥ط¬ظ…ط§ظ„ظٹ</th>
                <th className="px-4 py-3">ط§ظ„ظ…ط¯ظپظˆط¹</th>
                <th className="px-4 py-3">ط§ظ„ظ…طھط¨ظ‚ظٹ</th>
                <th className="px-4 py-3">ط§ظ„ط­ط§ظ„ط©</th>
                <th className="px-4 py-3">ط§ظ„ط¥ط¬ط±ط§ط،ط§طھ</th>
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
                    className="border-t border-slate-100"
                  >
                    <td className="px-4 py-3 font-semibold text-slate-800">
                      <span className="break-all">
                        {purchase.id}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-700">
                      {getSupplierName(purchase)}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {purchase.created_at
                        ? new Date(
                            purchase.created_at
                          ).toLocaleDateString('ar-EG')
                        : 'â€”'}
                    </td>
                    <td className="px-4 py-3 font-bold text-slate-900">
                      {money(purchase.total)}
                    </td>
                    <td className="px-4 py-3 font-semibold text-teal-700">
                      {money(purchase.amount_paid)}
                    </td>
                    <td className="px-4 py-3 font-semibold text-amber-700">
                      {money(remaining)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${statusStyle(
                          purchase.status
                        )}`}
                      >
                        {purchaseStatus(purchase.status)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {renderPurchaseActions(purchase)}
                    </td>
                  </tr>
                )
              })}

              {filteredPurchases.length === 0 && (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-10 text-center text-slate-500"
                  >
                    {purchases.length === 0
                      ? 'ظ„ط§ طھظˆط¬ط¯ ظپظˆط§طھظٹط± ظ…ط´طھط±ظٹط§طھ ط­طھظ‰ ط§ظ„ط¢ظ†.'
                      : 'ظ„ط§ طھظˆط¬ط¯ ظپظˆط§طھظٹط± طھط·ط§ط¨ظ‚ ط§ظ„ط¨ط­ط« ط£ظˆ ط§ظ„ظپظ„طھط± ط§ظ„ظ…ط­ط¯ط¯.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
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
                className="rounded-xl border border-slate-200 bg-white p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500">
                      ط±ظ‚ظ… ط§ظ„ظپط§طھظˆط±ط©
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
                  <p className="text-xs text-slate-500">ط§ظ„ظ…ظˆط±ط¯</p>
                  <p className="mt-1 font-bold text-slate-800">
                    {getSupplierName(purchase)}
                  </p>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs text-slate-500">ط§ظ„ط¥ط¬ظ…ط§ظ„ظٹ</p>
                    <p className="mt-1 font-bold text-slate-900">
                      {money(purchase.total)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">ط§ظ„طھط§ط±ظٹط®</p>
                    <p className="mt-1 font-semibold text-slate-700">
                      {purchase.created_at
                        ? new Date(
                            purchase.created_at
                          ).toLocaleDateString('ar-EG')
                        : 'â€”'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">ط§ظ„ظ…ط¯ظپظˆط¹</p>
                    <p className="mt-1 font-semibold text-teal-700">
                      {money(purchase.amount_paid)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">ط§ظ„ظ…طھط¨ظ‚ظٹ</p>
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
                ? 'ظ„ط§ طھظˆط¬ط¯ ظپظˆط§طھظٹط± ظ…ط´طھط±ظٹط§طھ ط­طھظ‰ ط§ظ„ط¢ظ†.'
                : 'ظ„ط§ طھظˆط¬ط¯ ظپظˆط§طھظٹط± طھط·ط§ط¨ظ‚ ط§ظ„ط¨ط­ط« ط£ظˆ ط§ظ„ظپظ„طھط± ط§ظ„ظ…ط­ط¯ط¯.'}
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
                  طھظپط§طµظٹظ„ ظپط§طھظˆط±ط© ط§ظ„ط´ط±ط§ط،
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  ظ…ط±ط§ط¬ط¹ط© ط§ظ„ط£طµظ†ط§ظپ ظˆط§ظ„ط§ط³طھظ„ط§ظ… ظˆط§ظ„ظ…ط¯ظپظˆط¹ط§طھ
                </p>
              </div>

              <button
                type="button"
                onClick={closeDetails}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-600 transition hover:bg-slate-50"
              >
                ط¥ط؛ظ„ط§ظ‚
              </button>
            </div>

            <div className="space-y-5 p-4 sm:p-6">
              {detailsLoading && (
                <div className="py-12 text-center text-sm font-semibold text-slate-500">
                  ط¬ط§ط±ظچ طھط­ظ…ظٹظ„ طھظپط§طµظٹظ„ ط§ظ„ظپط§طھظˆط±ط©...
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
                        ط§ظ„ظ…ظˆط±ط¯
                      </p>
                      <p className="mt-2 font-bold text-slate-900">
                        {details.purchase.supplier?.name ||
                          (currentPurchase
                            ? getSupplierName(currentPurchase)
                            : 'â€”')}
                      </p>
                    </div>

                    <div className="rounded-xl bg-slate-50 p-4">
                      <p className="text-xs font-medium text-slate-500">
                        ط±ظ‚ظ… ط§ظ„ظپط§طھظˆط±ط©
                      </p>
                      <p className="mt-2 break-all text-sm font-bold text-slate-900">
                        {details.purchase.id}
                      </p>
                    </div>

                    <div className="rounded-xl bg-slate-50 p-4">
                      <p className="text-xs font-medium text-slate-500">
                        ط­ط§ظ„ط© ط§ظ„ظپط§طھظˆط±ط©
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
                        ط§ظ„ظپط±ط¹
                      </p>
                      <p className="mt-2 font-bold text-slate-900">
                        {details.purchase.branch.name}
                      </p>
                    </div>
                  )}

                  <div>
                    <h3 className="mb-3 font-extrabold text-slate-900">
                      ط£طµظ†ط§ظپ ط§ظ„ظپط§طھظˆط±ط©
                    </h3>

                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full min-w-[650px] text-right text-sm">
                        <thead className="bg-slate-50 text-slate-600">
                          <tr>
                            <th className="px-4 py-3">ط§ظ„طµظ†ظپ</th>
                            <th className="px-4 py-3">ط§ظ„ظƒظ…ظٹط©</th>
                            <th className="px-4 py-3">ط§ظ„ظ…ط³طھظ„ظ…</th>
                            <th className="px-4 py-3">طھظƒظ„ظپط© ط§ظ„ظˆط­ط¯ط©</th>
                            <th className="px-4 py-3">ط§ظ„ط¥ط¬ظ…ط§ظ„ظٹ</th>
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
                                  'â€”'}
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
                                ظ„ط§ طھظˆط¬ط¯ ط£طµظ†ط§ظپ ظ…ط³ط¬ظ„ط© ظپظٹ ظ‡ط°ظ‡ ط§ظ„ظپط§طھظˆط±ط©.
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
                        طھط³ط¬ظٹظ„ ط§ط³طھظ„ط§ظ… ط§ظ„ط£طµظ†ط§ظپ
                      </h3>
                      <p className="mb-4 text-sm text-slate-600">
                        ط£ط¯ط®ظ„ ط§ظ„ظƒظ…ظٹط© ط§ظ„طھظٹ طھظ… ط§ط³طھظ„ط§ظ…ظ‡ط§ ظ„ظƒظ„ طµظ†ظپ. ظٹظ…ظƒظ†ظƒ طھط³ط¬ظٹظ„ ط§ظ„ط§ط³طھظ„ط§ظ… ط¹ظ„ظ‰ ظ…ط±ط§ط­ظ„.
                      </p>

                      <div className="space-y-3">
                        {details.items.map((item) => {
                          const remaining = Math.max(
                            0,
                            item.quantity -
                              Number(item.received_quantity ?? 0)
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
                                    'ط§ظ„طµظ†ظپ'}
                                </p>
                                <p className="mt-1 text-xs text-slate-500">
                                  ط§ظ„ظ…طھط¨ظ‚ظٹ ظ„ظ„ط§ط³طھظ„ط§ظ…: {remaining}
                                </p>
                              </div>

                              <input
                                type="number"
                                min="0"
                                max={remaining}
                                step="0.001"
                                value={
                                  receiptQuantities[item.id] ?? 0
                                }
                                onChange={(event) =>
                                  updateReceiptQuantity(
                                    item.id,
                                    Number(event.target.value)
                                  )
                                }
                                disabled={
                                  busy ||
                                  remaining <= 0 ||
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
                          طھظˆط¬ط¯ ظ…ط­ط§ظˆظ„ط© ط§ط³طھظ„ط§ظ… ط³ط§ط¨ظ‚ط© ظ„ظ… ظٹطھظ… ط§ظ„طھط£ظƒط¯ ظ…ظ† ظ†طھظٹط¬طھظ‡ط§. ط£ط¹ط¯ ط§ظ„ظ…ط­ط§ظˆظ„ط© ط¨ظ†ظپط³ ط§ظ„ظƒظ…ظٹط§طھ.
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => void receive()}
                        disabled={busy}
                        className="mt-4 w-full rounded-xl bg-teal-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {busy
                          ? 'ط¬ط§ط±ظچ طھط³ط¬ظٹظ„ ط§ظ„ط§ط³طھظ„ط§ظ…...'
                          : receiptAttempt
                            ? 'ط¥ط¹ط§ط¯ط© ظ…ط­ط§ظˆظ„ط© ط§ظ„ط§ط³طھظ„ط§ظ…'
                            : 'طھط³ط¬ظٹظ„ ط§ط³طھظ„ط§ظ… ط§ظ„ظƒظ…ظٹط§طھ'}
                      </button>
                    </div>
                  )}

                  <div className="rounded-xl border border-slate-200 p-4">
                    <h3 className="mb-3 font-extrabold text-slate-900">
                      ظ…ظ„ط®طµ ط§ظ„ط­ط³ط§ط¨
                    </h3>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <p className="text-xs text-slate-500">
                          ط¥ط¬ظ…ط§ظ„ظٹ ط§ظ„ظپط§طھظˆط±ط©
                        </p>
                        <p className="mt-1 font-extrabold text-slate-900">
                          {money(details.purchase.total_amount)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">
                          ط¥ط¬ظ…ط§ظ„ظٹ ط§ظ„ظ…ط¯ظپظˆط¹
                        </p>
                        <p className="mt-1 font-extrabold text-teal-700">
                          {money(details.purchase.paid_amount)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">
                          ط§ظ„ظ…ط¨ظ„ط؛ ط§ظ„ظ…طھط¨ظ‚ظٹ
                        </p>
                        <p className="mt-1 font-extrabold text-amber-700">
                          {money(details.purchase.remaining_amount)}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div>
                    <h3 className="mb-3 font-extrabold text-slate-900">
                      ط³ط¬ظ„ ط§ظ„ط¯ظپط¹ط§طھ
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
                                  : 'â€”'}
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
                        ظ„ط§ طھظˆط¬ط¯ ط¯ظپط¹ط§طھ ظ…ط³ط¬ظ„ط© ظ„ظ‡ط°ظ‡ ط§ظ„ظپط§طھظˆط±ط©.
                      </p>
                    )}
                  </div>

                  {details.purchase.notes && (
                    <div className="rounded-xl bg-slate-50 p-4">
                      <h3 className="mb-2 font-bold text-slate-800">
                        ظ…ظ„ط§ط­ط¸ط§طھ ط§ظ„ظپط§طھظˆط±ط©
                      </h3>
                      <p className="whitespace-pre-wrap text-sm leading-7 text-slate-600">
                        {details.purchase.notes}
                      </p>
                    </div>
                  )}

                  {currentPurchase &&
                    renderPaymentControls(currentPurchase)}
                </>
              )}
            </div>
          </section>
        </div>
      )}
    </main>
  )
}