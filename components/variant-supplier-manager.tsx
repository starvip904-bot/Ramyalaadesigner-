'use client'

import {
  useEffect,
  useState,
  useTransition,
  type FormEvent,
} from 'react'
import {
  listVariantSuppliersAction,
  setVariantSupplierAction,
  removeVariantSupplierAction,
  type VariantSupplier,
} from '@/app/actions/variant-suppliers'

type SupplierOption = {
  id: string
  name: string
  phone: string | null
  status: 'active' | 'inactive'
}

type Props = {
  variantId: string
  suppliers: SupplierOption[]
  canViewCost: boolean
}

export default function VariantSupplierManager({
  variantId,
  suppliers,
  canViewCost,
}: Props) {
  const [links, setLinks] = useState<VariantSupplier[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, startTransition] = useTransition()
  const [selectedSupplierId, setSelectedSupplierId] = useState('')
  const [unitCost, setUnitCost] = useState('0')
  const [isDefault, setIsDefault] = useState(false)
  const [error, setError] = useState('')

  const activeSuppliers = suppliers.filter(
    (supplier) => supplier.status === 'active'
  )

  useEffect(() => {
    let active = true

    const load = async () => {
      setLoading(true)
      setError('')

      try {
        const result = await listVariantSuppliersAction(variantId)

        if (active) {
          setLinks(result)
        }
      } catch (reason) {
        if (active) {
          setError(
            reason instanceof Error
              ? reason.message
              : 'تعذر تحميل الموردين المرتبطين بالمتغير.'
          )
        }
      } finally {
        if (active) {
          setLoading(false)
        }
      }
    }

    void load()

    return () => {
      active = false
    }
  }, [variantId])

  const handleSupplierChange = (supplierId: string) => {
    setSelectedSupplierId(supplierId)

    const existing = links.find(
      (link) => link.supplier_id === supplierId
    )

    if (existing) {
      setUnitCost(
        existing.unit_cost === null ? '0' : String(existing.unit_cost)
      )
      setIsDefault(existing.is_default)
    } else {
      setUnitCost('0')
      setIsDefault(links.length === 0)
    }
  }

  const saveLink = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')

    if (!canViewCost) {
      setError('إدارة تكاليف الموردين متاحة للمالك فقط.')
      return
    }

    if (!selectedSupplierId) {
      setError('اختر المورد أولًا.')
      return
    }

    const cost = Number(unitCost)

    if (!Number.isFinite(cost) || cost < 0) {
      setError('أدخل تكلفة توريد صحيحة لا تقل عن صفر.')
      return
    }

    startTransition(async () => {
      try {
        await setVariantSupplierAction({
          variantId,
          supplierId: selectedSupplierId,
          unitCost: cost,
          isDefault,
        })

        window.location.reload()
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : 'تعذر حفظ بيانات المورد.'
        )
      }
    })
  }

  const removeLink = (
    supplierId: string,
    supplierName: string
  ) => {
    if (!canViewCost) return

    const confirmed = window.confirm(
      `هل تريد إزالة المورد "${supplierName}" من هذا المتغير؟`
    )

    if (!confirmed) return

    setError('')

    startTransition(async () => {
      try {
        await removeVariantSupplierAction({
          variantId,
          supplierId,
        })

        window.location.reload()
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : 'تعذر إزالة المورد.'
        )
      }
    })
  }

  return (
    <div className="mt-4 rounded-xl border border-[#dcebe9] bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-extrabold text-[#172b3a]">
            موردو هذا المتغير
          </h4>
          <p className="mt-1 text-xs text-[#64748b]">
            {canViewCost
              ? 'اربط أكثر من مورد، وحدد تكلفة التوريد والمورد الافتراضي.'
              : 'يمكنك الاطلاع على أسماء الموردين المرتبطين بهذا المتغير.'}
          </p>
        </div>

        <span className="rounded-full bg-[#eaf7f5] px-3 py-1 text-xs font-bold text-[#087f70]">
          {links.length} مورد
        </span>
      </div>

      {error && (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-[#ffebeb] p-2 text-xs font-bold text-[#c43e3e]"
        >
          {error}
        </p>
      )}

      {loading ? (
        <p className="py-4 text-center text-xs text-[#64748b]">
          جارٍ تحميل الموردين...
        </p>
      ) : (
        <>
          <div className="mt-3 space-y-2">
            {links.map((link) => (
              <div
                key={link.supplier_id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#f7fafb] p-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-[#172b3a]">
                      {link.supplier_name}
                    </span>

                    {link.is_default && (
                      <span className="rounded-full bg-[#e4f4ef] px-2 py-1 text-[10px] font-bold text-[#087f70]">
                        المورد الافتراضي
                      </span>
                    )}
                  </div>

                  <p className="mt-1 text-xs text-[#64748b]">
                    {canViewCost && link.unit_cost !== null && (
                      <>
                        تكلفة التوريد:{' '}
                        {Number(link.unit_cost).toLocaleString('ar-EG')} ج.م
                        {link.supplier_phone ? ' · ' : ''}
                      </>
                    )}
                    {link.supplier_phone || ''}
                  </p>
                </div>

                {canViewCost && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        handleSupplierChange(link.supplier_id)
                      }
                      className="rounded-lg bg-[#eaf7f5] px-3 py-2 text-xs font-bold text-[#087f70] disabled:opacity-50"
                    >
                      تعديل التكلفة
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        removeLink(link.supplier_id, link.supplier_name)
                      }
                      className="rounded-lg bg-[#fff0f0] px-3 py-2 text-xs font-bold text-[#c43e3e] disabled:opacity-50"
                    >
                      إزالة
                    </button>
                  </div>
                )}
              </div>
            ))}

            {!links.length && (
              <p className="rounded-lg bg-[#f7fafb] p-3 text-center text-xs text-[#64748b]">
                لا يوجد مورد مرتبط بهذا المتغير حتى الآن.
              </p>
            )}
          </div>

          {canViewCost ? (
            <form
              onSubmit={saveLink}
              className="mt-4 space-y-3 border-t border-[#edf0f3] pt-4"
            >
              <h5 className="text-sm font-bold text-[#172b3a]">
                إضافة مورد أو تحديث تكلفته
              </h5>

              <label className="flex flex-col gap-2 text-xs font-bold text-[#465260]">
                المورد
                <select
                  value={selectedSupplierId}
                  onChange={(event) =>
                    handleSupplierChange(event.target.value)
                  }
                  className="w-full rounded-lg border border-[#e2e8f0] bg-white px-3 py-2.5 outline-none focus:border-[#0d9488]"
                >
                  <option value="">اختر المورد</option>

                  {activeSuppliers.map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>
                      {supplier.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-2 text-xs font-bold text-[#465260]">
                تكلفة التوريد لهذا المورد بالجنيه
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={unitCost}
                  onChange={(event) => setUnitCost(event.target.value)}
                  className="w-full rounded-lg border border-[#e2e8f0] bg-white px-3 py-2.5 outline-none focus:border-[#0d9488]"
                />
              </label>

              <label className="flex items-center gap-2 text-xs font-bold text-[#465260]">
                <input
                  type="checkbox"
                  checked={isDefault}
                  onChange={(event) => setIsDefault(event.target.checked)}
                  className="h-4 w-4 accent-[#0d9488]"
                />
                تعيين هذا المورد كمورد افتراضي للمتغير
              </label>

              <button
                type="submit"
                disabled={
                  busy ||
                  !selectedSupplierId ||
                  !activeSuppliers.length
                }
                className="w-full rounded-lg bg-[#0d9488] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
              >
                {busy ? 'جارٍ الحفظ...' : 'حفظ ربط المورد'}
              </button>

              {!activeSuppliers.length && (
                <p className="text-xs text-[#b7791f]">
                  لا يوجد مورد نشط. أضف موردًا أو فعّل موردًا من قسم الموردين أولًا.
                </p>
              )}
            </form>
          ) : (
            <p className="mt-4 rounded-lg bg-[#f7fafb] p-3 text-xs leading-6 text-[#64748b]">
              بيانات تكلفة التوريد وإدارتها متاحة للمالك فقط.
            </p>
          )}
        </>
      )}
    </div>
  )
}
