
'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  createPurchase,
  receivePurchase,
  recordSupplierPayment,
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
}

type Line = {
  variant_id: string
  quantity: number
  unit_cost: number
  discount: number
}

type PurchaseInput = {
  branchId: string
  supplierId: string | null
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
}

type PaymentAttempt = {
  key: string
  amount: number
}

type PurchaseAttempt = {
  key: string
  input: PurchaseInput
  total: number
}

const PURCHASE_ATTEMPT_STORAGE_KEY = (storeId: string) =>
  `dokkan:purchase-attempt:${storeId}`

const PAYMENT_ATTEMPTS_STORAGE_KEY = (storeId: string) =>
  `dokkan:supplier-payment-attempts:${storeId}`

function isValidPaymentAttempts(
  value: unknown
): value is Record<string, PaymentAttempt> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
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
      candidate.amount > 0
    )
  })
}

function isValidPurchaseAttempt(value: unknown): value is PurchaseAttempt {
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
    (typeof input.supplierId === 'string' || input.supplierId === null) &&
    typeof input.notes === 'string' &&
    Array.isArray(input.items) &&
    input.items.length > 0 &&
    input.items.every((line) =>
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

function formatMoney(value: number) {
  return `${value.toFixed(2)} EGP`
}

function getPurchaseStatus(status: string) {
  const labels: Record<string, string> = {
    pending: 'مسودة',
    paid: 'مدفوعة',
    received: 'تم الاستلام',
    partially_received: 'استلام جزئي',
    cancelled: 'ملغاة',
  }

  return labels[status] ?? status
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

  const firstVariant =
    catalog.products[0]?.dokkan_product_variants[0]

  const [purchases, setPurchases] = useState(initialPurchases)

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

  const [paymentAttempts, setPaymentAttempts] = useState<
    Record<string, PaymentAttempt>
  >({})

  // نحفظ محاولة إنشاء الفاتورة كاملة لإعادة إرسال نفس الطلب.
  const [purchaseAttempt, setPurchaseAttempt] =
    useState<PurchaseAttempt | null>(null)

  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setPurchases(initialPurchases)
  }, [initialPurchases])

  // استعادة محاولة إنشاء الفاتورة بعد تحديث الصفحة.
  // المفتاح مرتبط بالمتجر حتى لا تختلط محاولات المتاجر المختلفة.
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

  // استعادة محاولات دفعات الموردين بعد تحديث الصفحة.
  // نحفظها حسب المتجر، وبحسب رقم فاتورة الشراء داخل المتجر.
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

  // عند وجود محاولة معلقة، نستخدم بياناتها المحفوظة
  // ولا نسمح بتغيير محتوى الفاتورة.
  const purchaseFormLocked = busy || Boolean(purchaseAttempt)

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

  const submit = async () => {
    if (busy) return

    // إعادة المحاولة تستخدم المفتاح والبيانات نفسيهما.
    let attempt = purchaseAttempt

    if (!attempt) {
      if (!branchId) {
        setMessage('اختر الفرع أولاً.')
        return
      }

      if (lines.length === 0) {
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
          line.discount > line.quantity * line.unit_cost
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
        supplierId: supplierId || null,
        notes: '',
        items: lines.map((line) => ({ ...line })),
      }

      attempt = {
        key: crypto.randomUUID(),
        input,
        total,
      }

      // نحفظ المحاولة في المتصفح قبل إرسال الطلب.
      // إذا تعذر الحفظ لا نرسل الطلب حتى لا نفقد مفتاح إعادة المحاولة.
      try {
        sessionStorage.setItem(
          PURCHASE_ATTEMPT_STORAGE_KEY(storeId),
          JSON.stringify(attempt)
        )
      } catch {
        setMessage(
          'تعذر حفظ محاولة الفاتورة في المتصفح. تحقق من إعدادات التخزين ثم حاول مرة أخرى.'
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
        // لا نضيف الفاتورة مرتين إذا كانت موجودة بالفعل.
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
          },
          ...current,
        ]
      })

      // مسح المحاولة بعد تأكيد نجاح الإنشاء فقط.
      setPurchaseAttempt(null)

      try {
        sessionStorage.removeItem(
          PURCHASE_ATTEMPT_STORAGE_KEY(storeId)
        )
      } catch {
        // حتى لو تعذر المسح، سيظل المفتاح نفسه آمناً
        // لأن قاعدة البيانات تتحقق من idempotency.
      }

      setMessage('تم إنشاء فاتورة الشراء كمسودة.')
      router.refresh()
    } catch (error) {
      // لا نمسح المفتاح عند الفشل؛ قد تكون قاعدة البيانات
      // أنشأت الفاتورة بالفعل ولم يصل الرد إلى المتصفح.
      setMessage(
        error instanceof Error
          ? `${error.message} يمكنك إعادة المحاولة بنفس البيانات.`
          : 'تعذر تأكيد إنشاء الفاتورة. أعد المحاولة بنفس البيانات.'
      )
    } finally {
      setBusy(false)
    }
  }

  const receive = async (purchase: Purchase) => {
    if (busy) return

    setBusy(true)
    setMessage('')

    try {
      await receivePurchase(storeId, purchase.id)

      setPurchases((current) =>
        current.map((item) =>
          item.id === purchase.id
            ? { ...item, status: 'received' }
            : item
        )
      )

      setMessage(
        purchase.status === 'partially_received'
          ? 'تم استكمال استلام الكميات المتبقية وتحديث المخزون.'
          : 'تم استلام الفاتورة وتحديث المخزون.'
      )

      router.refresh()
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'تعذر الاستلام.'
      )
    } finally {
      setBusy(false)
    }
  }

  const pay = async (purchase: Purchase) => {
    if (busy) return

    const existingAttempt = paymentAttempts[purchase.id]

    // إعادة المحاولة تستخدم نفس المبلغ والمفتاح السابقين.
    const amount = existingAttempt
      ? existingAttempt.amount
      : Number(paymentAmounts[purchase.id])

    const remaining =
      Number(purchase.total) - Number(purchase.amount_paid)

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
      }

    // نحفظ المفتاح والمبلغ قبل إرسال الدفعة.
    // إعادة المحاولة بعد تحديث الصفحة ستستخدم القيم نفسها.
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
        'تعذر حفظ محاولة دفع المورد في المتصفح. لم يتم إرسال الدفعة؛ تحقق من إعدادات التخزين ثم حاول مرة أخرى.'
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
        'cash',
        '',
        attempt.key
      )

      if (!result.ok) {
        setMessage(
          `${result.message} (${result.diagnosticId}) أعد المحاولة بنفس المبلغ.`
        )
        return
      }

      const remainingAttempts = { ...paymentAttempts }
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
        // قاعدة البيانات تستخدم مفتاح idempotency؛
        // تعذر المسح لا يبرر إنشاء مفتاح جديد للدفعة.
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
      router.refresh()
    } catch {
      // نحتفظ بالمبلغ والمفتاح حتى لا ننشئ دفعة مكررة.
      setMessage(
        'لم نتمكن من تأكيد نتيجة الدفع. أعد المحاولة بنفس المبلغ دون تغييره.'
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <main
      className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6"
      dir="rtl"
    >
      <header>
        <p className="text-sm text-muted-foreground">
          المشتريات
        </p>

        <h1 className="text-3xl font-semibold">
          فواتير الشراء ومدفوعات الموردين
        </h1>
      </header>

      {message && (
        <p
          className="rounded-md border p-3 text-sm"
          role="status"
        >
          {message}
        </p>
      )}

      <section className="rounded-xl border bg-card p-5">
        <h2 className="mb-4 text-xl font-semibold">
          فاتورة شراء جديدة
        </h2>

        {purchaseAttempt && (
          <p className="mb-4 rounded-md border p-3 text-sm">
            توجد محاولة إنشاء لم يتم تأكيد نتيجتها بعد.
            أعد المحاولة لإرسال نفس الفاتورة دون إنشاء طلب جديد.
          </p>
        )}

        <div className="grid gap-3 md:grid-cols-2">
          <select
            className="rounded-md border bg-background p-2"
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            disabled={purchaseFormLocked}
          >
            <option value="">اختر الفرع</option>

            {catalog.branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </select>

          <select
            className="rounded-md border bg-background p-2"
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
            disabled={purchaseFormLocked}
          >
            <option value="">بدون مورد</option>

            {catalog.suppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.name}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-4 flex flex-col gap-3">
          {lines.map((line, index) => (
            <div
              className="grid gap-3 rounded-lg border p-3 md:grid-cols-5"
              key={`${index}-${line.variant_id}`}
            >
              <select
                className="rounded-md border bg-background p-2 md:col-span-2"
                value={line.variant_id}
                onChange={(e) =>
                  updateLine(index, {
                    variant_id: e.target.value,
                  })
                }
                disabled={purchaseFormLocked}
              >
                {catalog.products
                  .flatMap((product) =>
                    product.dokkan_product_variants.map(
                      (variant) => ({
                        ...variant,
                        productName: product.name,
                      })
                    )
                  )
                  .map((variant) => (
                    <option
                      key={variant.id}
                      value={variant.id}
                    >
                      {variant.productName} ·{' '}
                      {variant.size ?? '-'} ·{' '}
                      {variant.color ?? '-'}
                    </option>
                  ))}
              </select>

              <input
                className="rounded-md border bg-background p-2"
                type="number"
                min="0.01"
                step="0.01"
                value={line.quantity}
                disabled={purchaseFormLocked}
                onChange={(e) =>
                  updateLine(index, {
                    quantity: Number(e.target.value),
                  })
                }
                placeholder="الكمية"
              />

              <input
                className="rounded-md border bg-background p-2"
                type="number"
                min="0"
                step="0.01"
                value={line.unit_cost}
                disabled={purchaseFormLocked}
                onChange={(e) =>
                  updateLine(index, {
                    unit_cost: Number(e.target.value),
                  })
                }
                placeholder="تكلفة الوحدة"
              />

              <input
                className="rounded-md border bg-background p-2"
                type="number"
                min="0"
                step="0.01"
                value={line.discount}
                disabled={purchaseFormLocked}
                onChange={(e) =>
                  updateLine(index, {
                    discount: Number(e.target.value),
                  })
                }
                placeholder="الخصم"
              />
            </div>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="rounded-md border px-4 py-2"
            disabled={!firstVariant || purchaseFormLocked}
            onClick={() =>
              firstVariant &&
              setLines((current) => [
                ...current,
                {
                  variant_id: firstVariant.id,
                  quantity: 1,
                  unit_cost: Number(firstVariant.cost ?? 0),
                  discount: 0,
                },
              ])
            }
          >
            إضافة صنف
          </button>

          <span className="font-semibold">
            الإجمالي: {formatMoney(total)}
          </span>

          <button
            type="button"
            className="rounded-md bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50"
            disabled={
              busy ||
              (!purchaseAttempt &&
                (!branchId || lines.length === 0))
            }
            onClick={submit}
          >
            {busy
              ? 'جارٍ الحفظ...'
              : purchaseAttempt
                ? 'إعادة المحاولة بنفس الفاتورة'
                : 'حفظ المسودة'}
          </button>
        </div>
      </section>

      <section className="rounded-xl border bg-card p-5">
        <h2 className="mb-4 text-xl font-semibold">
          سجل الفواتير
        </h2>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-sm">
            <thead>
              <tr className="border-b">
                <th className="p-2">التاريخ</th>
                <th className="p-2">الحالة</th>
                <th className="p-2">الإجمالي</th>
                <th className="p-2">المدفوع</th>
                <th className="p-2">المتبقي</th>
                <th className="p-2">إجراءات</th>
              </tr>
            </thead>

            <tbody>
              {purchases.map((purchase) => {
                const totalAmount = Number(purchase.total) || 0
                const paidAmount = Number(purchase.amount_paid) || 0

                const remaining = Math.max(
                  0,
                  totalAmount - paidAmount
                )

                const canReceive =
                  purchase.status === 'pending' ||
                  purchase.status === 'paid' ||
                  purchase.status === 'partially_received'

                const paymentAttempt =
                  paymentAttempts[purchase.id]

                const canPay =
                  remaining > 0 &&
                  purchase.status !== 'cancelled'

                return (
                  <tr
                    key={purchase.id}
                    className="border-b"
                  >
                    <td className="p-2">
                      {new Date(
                        purchase.created_at
                      ).toLocaleDateString('ar-EG')}
                    </td>

                    <td className="p-2">
                      {getPurchaseStatus(purchase.status)}
                    </td>

                    <td className="p-2">
                      {formatMoney(totalAmount)}
                    </td>

                    <td className="p-2">
                      {formatMoney(paidAmount)}
                    </td>

                    <td className="p-2">
                      {formatMoney(remaining)}
                    </td>

                    <td className="p-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {canReceive && (
                          <button
                            type="button"
                            className="rounded-md border px-3 py-1 disabled:opacity-50"
                            disabled={busy}
                            onClick={() => receive(purchase)}
                          >
                            {purchase.status === 'partially_received'
                              ? 'استكمال الاستلام'
                              : 'استلام'}
                          </button>
                        )}

                        {canPay && (
                          <>
                            <input
                              className="w-24 rounded-md border bg-background px-2 py-1 disabled:opacity-60"
                              type="number"
                              min="0.01"
                              max={remaining}
                              step="0.01"
                              disabled={
                                busy || Boolean(paymentAttempt)
                              }
                              value={
                                paymentAttempt
                                  ? String(paymentAttempt.amount)
                                  : paymentAmounts[purchase.id] ?? ''
                              }
                              onChange={(e) =>
                                setPaymentAmounts((current) => ({
                                  ...current,
                                  [purchase.id]: e.target.value,
                                }))
                              }
                              placeholder="دفعة"
                            />

                            <button
                              type="button"
                              className="rounded-md border px-3 py-1 disabled:opacity-50"
                              disabled={
                                busy ||
                                (!paymentAttempt &&
                                  !paymentAmounts[purchase.id])
                              }
                              onClick={() => pay(purchase)}
                            >
                              {paymentAttempt
                                ? 'إعادة المحاولة بنفس المبلغ'
                                : 'دفع'}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}

              {purchases.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="p-6 text-center text-muted-foreground"
                  >
                    لا توجد فواتير شراء حتى الآن.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  )
}
