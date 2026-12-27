'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  CalendarDays,
  Clock3,
  RefreshCw,
  Save,
} from 'lucide-react'
import {
  getEmployeeWeeklyShifts,
  saveEmployeeWeeklySchedule,
  type EmployeeWeeklyShiftInput,
} from '@/app/actions/employee-schedule'

type Employee = {
  id: string
  name: string
  status: 'active' | 'inactive'
  branch_id: string | null
  branch_ids?: string[]
}

type Branch = {
  id: string
  name: string
  status: string
}

type BreakMode = 'none' | 'fixed' | 'variable'

type Shift = EmployeeWeeklyShiftInput & {
  id?: string
}

type Props = {
  employees: Employee[]
  branches: Branch[]
}

const DAYS = [
  { value: 6, label: 'السبت' },
  { value: 0, label: 'الأحد' },
  { value: 1, label: 'الاثنين' },
  { value: 2, label: 'الثلاثاء' },
  { value: 3, label: 'الأربعاء' },
  { value: 4, label: 'الخميس' },
  { value: 5, label: 'الجمعة' },
]

function emptyShift(
  weekday: number,
  shiftNumber: 1 | 2
): Shift {
  return {
    weekday,
    shiftNumber,
    startsAt: shiftNumber === 1 ? '09:00' : '16:00',
    endsAt: shiftNumber === 1 ? '17:00' : '22:00',
    graceMinutes: 10,
    breakMode: 'none',
    fixedBreakMinutes: 0,
    isActive: false,
  }
}

function getEmployeeBranches(employee: Employee) {
  if (Array.isArray(employee.branch_ids)) {
    return employee.branch_ids
  }

  return employee.branch_id ? [employee.branch_id] : []
}

export default function EmployeeWeeklySchedule({
  employees,
  branches,
}: Props) {
  const activeEmployees = useMemo(
    () => employees.filter((item) => item.status === 'active'),
    [employees]
  )

  const activeBranches = useMemo(
    () => branches.filter((item) => item.status === 'active'),
    [branches]
  )

  const [branchId, setBranchId] = useState(
    activeBranches[0]?.id || ''
  )
  const [employeeId, setEmployeeId] = useState('')
  const [shifts, setShifts] = useState<Shift[]>([])
  const [reason, setReason] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)

  const branchEmployees = useMemo(
    () =>
      activeEmployees.filter((employee) =>
        getEmployeeBranches(employee).includes(branchId)
      ),
    [activeEmployees, branchId]
  )

  useEffect(() => {
    if (
      !branchEmployees.some(
        (employee) => employee.id === employeeId
      )
    ) {
      setEmployeeId(branchEmployees[0]?.id || '')
    }
  }, [branchEmployees, employeeId])

  useEffect(() => {
    let cancelled = false

    async function loadSchedule() {
      if (!employeeId || !branchId) {
        setShifts([])
        return
      }

      setLoading(true)
      setError('')
      setSuccess('')

      try {
        const data = await getEmployeeWeeklyShifts(
          employeeId,
          branchId
        )

        if (cancelled) return

        const loaded = data as Array<{
          id: string
          weekday: number
          shift_number: number
          starts_at: string
          ends_at: string
          grace_minutes: number
          break_mode: BreakMode
          fixed_break_minutes: number
          is_active: boolean
        }>

        const complete: Shift[] = []

        for (const day of DAYS) {
          for (const number of [1, 2] as const) {
            const existing = loaded.find(
              (item) =>
                item.weekday === day.value &&
                item.shift_number === number
            )

            complete.push(
              existing
                ? {
                    id: existing.id,
                    weekday: existing.weekday,
                    shiftNumber: existing.shift_number as 1 | 2,
                    startsAt: existing.starts_at.slice(0, 5),
                    endsAt: existing.ends_at.slice(0, 5),
                    graceMinutes: existing.grace_minutes,
                    breakMode: existing.break_mode,
                    fixedBreakMinutes:
                      existing.fixed_break_minutes,
                    isActive: existing.is_active,
                  }
                : emptyShift(day.value, number)
            )
          }
        }

        setShifts(complete)
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'تعذر تحميل جدول الورديات'
          )
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void loadSchedule()

    return () => {
      cancelled = true
    }
  }, [employeeId, branchId, refreshKey])

  function updateShift(
    weekday: number,
    shiftNumber: 1 | 2,
    changes: Partial<Shift>
  ) {
    setShifts((current) =>
      current.map((item) =>
        item.weekday === weekday &&
        item.shiftNumber === shiftNumber
          ? { ...item, ...changes }
          : item
      )
    )

    setError('')
    setSuccess('')
  }

  async function saveSchedule() {
    if (!employeeId || !branchId) {
      setError('اختر الفرع والموظف أولاً')
      return
    }

    if (reason.trim().length < 3) {
      setError('اكتب سبب حفظ أو تعديل الجدول')
      return
    }

    const enabled = shifts.filter((item) => item.isActive)

    if (enabled.length === 0) {
      setError('فعّل وردية واحدة على الأقل قبل الحفظ')
      return
    }

    for (const shift of enabled) {
      if (
        !shift.startsAt ||
        !shift.endsAt ||
        shift.startsAt === shift.endsAt
      ) {
        const dayName =
          DAYS.find((day) => day.value === shift.weekday)?.label ||
          ''

        setError(
          `راجع مواعيد ${dayName} - الوردية ${shift.shiftNumber}`
        )
        return
      }
    }

    setSaving(true)
    setError('')
    setSuccess('')

    try {
      await saveEmployeeWeeklySchedule({
        employeeId,
        branchId,
        shifts: shifts.map((shift) => ({
          weekday: shift.weekday,
          shiftNumber: shift.shiftNumber,
          startsAt: shift.startsAt,
          endsAt: shift.endsAt,
          graceMinutes: shift.graceMinutes,
          breakMode: shift.breakMode,
          fixedBreakMinutes: shift.fixedBreakMinutes,
          isActive: shift.isActive,
        })),
        changeReason: reason.trim(),
      })

      setSuccess('تم حفظ جدول الورديات بالكامل بنجاح')
      setReason('')
      setRefreshKey((value) => value + 1)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر حفظ جدول الورديات'
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-5" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold">
            جدول الورديات الأسبوعي
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            حدد مواعيد العمل لكل موظف حسب الفرع.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setRefreshKey((value) => value + 1)}
          disabled={loading || saving || !employeeId}
          className="flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-bold disabled:opacity-50"
        >
          <RefreshCw size={17} />
          تحديث
        </button>
      </div>

      <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm leading-7 text-blue-800">
        يمكنك تشغيل وردية واحدة أو ورديتين في اليوم، وترك اليوم
        بدون ورديات ليكون يوم راحة. حفظ الجدول يتم دفعة واحدة.
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-bold text-red-700">
          {error}
        </div>
      )}

      {success && (
        <div className="rounded-xl border border-green-200 bg-green-50 p-3 text-sm font-bold text-green-700">
          {success}
        </div>
      )}

      <section className="grid gap-4 rounded-2xl border bg-white p-4 sm:grid-cols-2">
        <label className="space-y-2 text-sm font-bold">
          الفرع
          <select
            value={branchId}
            onChange={(event) => {
              setBranchId(event.target.value)
              setError('')
              setSuccess('')
            }}
            className="w-full rounded-xl border bg-white px-3 py-3 font-normal"
          >
            <option value="">اختر الفرع</option>
            {activeBranches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-2 text-sm font-bold">
          الموظف
          <select
            value={employeeId}
            onChange={(event) => setEmployeeId(event.target.value)}
            disabled={!branchId || branchEmployees.length === 0}
            className="w-full rounded-xl border bg-white px-3 py-3 font-normal disabled:bg-slate-100"
          >
            <option value="">اختر الموظف</option>
            {branchEmployees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.name}
              </option>
            ))}
          </select>
        </label>
      </section>

      {!branchEmployees.length && branchId && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          لا يوجد موظفون نشطون مرتبطون بهذا الفرع.
        </div>
      )}

      {loading && (
        <div className="rounded-xl border bg-white p-6 text-center text-sm text-slate-500">
          جاري تحميل جدول الورديات...
        </div>
      )}

      {employeeId && !loading && (
        <>
          <div className="space-y-4">
            {DAYS.map((day) => (
              <section
                key={day.value}
                className="overflow-hidden rounded-2xl border bg-white"
              >
                <div className="flex items-center gap-2 border-b bg-slate-50 p-4">
                  <CalendarDays
                    size={19}
                    className="text-teal-700"
                  />
                  <h3 className="font-extrabold">{day.label}</h3>

                  <span className="mr-auto text-xs text-slate-500">
                    {shifts.some(
                      (item) =>
                        item.weekday === day.value &&
                        item.isActive
                    )
                      ? 'يوم عمل'
                      : 'يوم راحة'}
                  </span>
                </div>

                <div className="space-y-4 p-4">
                  {([1, 2] as const).map((number) => {
                    const shift = shifts.find(
                      (item) =>
                        item.weekday === day.value &&
                        item.shiftNumber === number
                    )

                    if (!shift) return null

                    return (
                      <div
                        key={number}
                        className="space-y-4 rounded-xl border p-4"
                      >
                        <label className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={shift.isActive}
                            onChange={(event) =>
                              updateShift(day.value, number, {
                                isActive: event.target.checked,
                              })
                            }
                            className="h-5 w-5 accent-teal-700"
                          />
                          <span className="font-bold">
                            الوردية {number}
                          </span>
                          <span className="text-xs text-slate-500">
                            {shift.isActive ? 'مفعلة' : 'غير مفعلة'}
                          </span>
                        </label>

                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className="space-y-2 text-sm font-semibold">
                            <span className="flex items-center gap-2">
                              <Clock3 size={15} />
                              بداية الوردية
                            </span>
                            <input
                              type="time"
                              value={shift.startsAt}
                              disabled={!shift.isActive}
                              onChange={(event) =>
                                updateShift(day.value, number, {
                                  startsAt: event.target.value,
                                })
                              }
                              className="w-full rounded-xl border px-3 py-3 disabled:bg-slate-100"
                            />
                          </label>

                          <label className="space-y-2 text-sm font-semibold">
                            <span className="flex items-center gap-2">
                              <Clock3 size={15} />
                              نهاية الوردية
                            </span>
                            <input
                              type="time"
                              value={shift.endsAt}
                              disabled={!shift.isActive}
                              onChange={(event) =>
                                updateShift(day.value, number, {
                                  endsAt: event.target.value,
                                })
                              }
                              className="w-full rounded-xl border px-3 py-3 disabled:bg-slate-100"
                            />
                          </label>

                          <label className="space-y-2 text-sm font-semibold">
                            فترة السماح بالدقائق
                            <input
                              type="number"
                              min={0}
                              max={240}
                              value={shift.graceMinutes}
                              disabled={!shift.isActive}
                              onChange={(event) =>
                                updateShift(day.value, number, {
                                  graceMinutes: Number(
                                    event.target.value
                                  ),
                                })
                              }
                              className="w-full rounded-xl border px-3 py-3 disabled:bg-slate-100"
                            />
                          </label>

                          <label className="space-y-2 text-sm font-semibold">
                            نوع الاستراحة
                            <select
                              value={shift.breakMode}
                              disabled={!shift.isActive}
                              onChange={(event) => {
                                const mode = event.target
                                  .value as BreakMode

                                updateShift(day.value, number, {
                                  breakMode: mode,
                                  fixedBreakMinutes:
                                    mode === 'fixed'
                                      ? Math.max(
                                          shift.fixedBreakMinutes,
                                          1
                                        )
                                      : 0,
                                })
                              }}
                              className="w-full rounded-xl border px-3 py-3 disabled:bg-slate-100"
                            >
                              <option value="none">بدون استراحة</option>
                              <option value="fixed">
                                استراحة بمدة ثابتة
                              </option>
                              <option value="variable">
                                استراحة بمدة متغيرة
                              </option>
                            </select>
                          </label>

                          {shift.breakMode === 'fixed' && (
                            <label className="space-y-2 text-sm font-semibold sm:col-span-2">
                              مدة الاستراحة بالدقائق
                              <input
                                type="number"
                                min={1}
                                max={600}
                                value={shift.fixedBreakMinutes}
                                disabled={!shift.isActive}
                                onChange={(event) =>
                                  updateShift(day.value, number, {
                                    fixedBreakMinutes: Number(
                                      event.target.value
                                    ),
                                  })
                                }
                                className="w-full rounded-xl border px-3 py-3 disabled:bg-slate-100"
                              />
                            </label>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            ))}
          </div>

          <section className="space-y-4 rounded-2xl border bg-white p-4">
            <label className="block space-y-2 text-sm font-bold">
              سبب حفظ أو تعديل الجدول
              <textarea
                rows={3}
                maxLength={500}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="مثال: تنظيم مواعيد العمل الأسبوعية"
                className="w-full rounded-xl border px-3 py-3 font-normal"
              />
            </label>

            <button
              type="button"
              onClick={saveSchedule}
              disabled={saving || loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-3 font-bold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Save size={18} />
              {saving ? 'جاري حفظ الجدول...' : 'حفظ جدول الورديات بالكامل'}
            </button>
          </section>
        </>
      )}
    </div>
  )
}