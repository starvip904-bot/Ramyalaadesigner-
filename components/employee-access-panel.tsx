'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  ShieldCheck,
  LockKeyhole,
  Save,
  RefreshCw,
  Building2,
  AlertTriangle,
  LogIn,
  LogOut,
  CheckCircle2,
} from 'lucide-react'

import {
  getEmployeeAccessConfig,
  saveEmployeeAccessConfig,
} from '@/app/actions/employee-access'

import { setEmployeePin } from '@/app/actions/employee-sessions'
import {
  startEmployeeSession,
  endEmployeeSession,
} from '@/app/actions/employee-sessions'

type Employee = {
  id: string
  name: string
  status: 'active' | 'inactive'
  role?: string
  branch_id: string | null
  branch_ids?: string[]
}

type Branch = {
  id: string
  name: string
  status: string
}

type PermissionKey =
  | 'pos_sales'
  | 'products_inventory'
  | 'purchases_suppliers'
  | 'inventory_counts_transfers'
  | 'returns'
  | 'reports'
  | 'expenses_cash'

type PermissionItem = {
  permission_key: PermissionKey
  allowed: boolean
  branch_scope: 'all_assigned' | 'selected'
  branch_ids: string[]
}

type PermissionDefinition = {
  key: PermissionKey
  title: string
  description: string
}

const PERMISSION_DEFINITIONS: PermissionDefinition[] = [
  {
    key: 'pos_sales',
    title: 'نقطة البيع والمبيعات',
    description: 'العمل على شاشة البيع وفواتير المبيعات.',
  },
  {
    key: 'products_inventory',
    title: 'المنتجات والمخزون',
    description: 'إضافة المنتجات وتعديلها ومتابعة المخزون.',
  },
  {
    key: 'purchases_suppliers',
    title: 'الموردون والمشتريات',
    description: 'إدارة الموردين وفواتير مشتريات الموردين.',
  },
  {
    key: 'inventory_counts_transfers',
    title: 'الجرد والتحويلات',
    description: 'تنفيذ عمليات الجرد والتحويل بين الفروع.',
  },
  {
    key: 'returns',
    title: 'المرتجعات والاستبدال',
    description: 'التعامل مع طلبات المرتجعات والاستبدال.',
  },
  {
    key: 'reports',
    title: 'التقارير',
    description: 'عرض تقارير المبيعات والمخزون والأداء.',
  },
  {
    key: 'expenses_cash',
    title: 'المصروفات والنقدية',
    description: 'متابعة المصروفات وحركة النقدية.',
  },
]

type Props = {
  employees: Employee[]
  branches: Branch[]
}

type AccessConfig = {
  employee_id: string
  employee_status: string
  pin_configured: boolean
  permissions: PermissionItem[]
}

function getEmployeeBranches(employee: Employee) {
  if (Array.isArray(employee.branch_ids)) {
    return employee.branch_ids
  }

  return employee.branch_id ? [employee.branch_id] : []
}

function isManagerEmployee(employee: Employee | undefined) {
  return employee?.role === 'manager'
}

export default function EmployeeAccessPanel({
  employees,
  branches,
}: Props) {
  const activeEmployees = useMemo(
    () => employees.filter((employee) => employee.status === 'active'),
    [employees]
  )

  const activeBranches = useMemo(
    () => branches.filter((branch) => branch.status === 'active'),
    [branches]
  )

  const [employeeId, setEmployeeId] = useState('')
  const [config, setConfig] = useState<AccessConfig | null>(null)
  const [permissions, setPermissions] = useState<PermissionItem[]>([])
  const [pin, setPin] = useState('')
  const [sessionBranchId, setSessionBranchId] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const selectedEmployee = activeEmployees.find(
    (employee) => employee.id === employeeId
  )

  const selectedIsManager = isManagerEmployee(selectedEmployee)

  const employeeBranchIds = selectedEmployee
    ? getEmployeeBranches(selectedEmployee)
    : []

  const employeeBranches = activeBranches.filter((branch) =>
    employeeBranchIds.includes(branch.id)
  )

  useEffect(() => {
    if (!employeeId) {
      setConfig(null)
      setPermissions([])
      return
    }

    let cancelled = false

    async function loadConfig() {
      setLoading(true)
      setError('')
      setMessage('')

      try {
        const result = await getEmployeeAccessConfig(employeeId)
        if (cancelled) return

        const access = result as AccessConfig
        setConfig(access)

        const saved = Array.isArray(access.permissions)
          ? access.permissions
          : []

        const normalized = PERMISSION_DEFINITIONS.map((definition) => {
          const existing = saved.find(
            (item) => item.permission_key === definition.key
          )

          return {
            permission_key: definition.key,
            allowed: existing?.allowed ?? false,
            branch_scope: existing?.branch_scope ?? 'all_assigned',
            branch_ids: existing?.branch_ids ?? [],
          }
        })

        setPermissions(normalized)

        const firstBranch = employeeBranches[0]?.id || ''
        setSessionBranchId(firstBranch)
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'تعذر تحميل إعدادات الموظف'
          )
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    loadConfig()

    return () => {
      cancelled = true
    }
  }, [employeeId])

  function updatePermission(
    key: PermissionKey,
    changes: Partial<PermissionItem>
  ) {
    setPermissions((current) =>
      current.map((item) =>
        item.permission_key === key
          ? { ...item, ...changes }
          : item
      )
    )
  }

  function togglePermissionBranch(
    key: PermissionKey,
    branchId: string
  ) {
    setPermissions((current) =>
      current.map((item) => {
        if (item.permission_key !== key) return item

        const exists = item.branch_ids.includes(branchId)

        return {
          ...item,
          branch_ids: exists
            ? item.branch_ids.filter((id) => id !== branchId)
            : [...item.branch_ids, branchId],
        }
      })
    )
  }

  async function savePin() {
    if (!employeeId) {
      setError('اختر الموظف أولًا')
      return
    }

    if (!/^\d{6,12}$/.test(pin)) {
      setError('رمز PIN يجب أن يتكون من 6 إلى 12 رقمًا')
      return
    }

    setSaving(true)
    setError('')
    setMessage('')

    try {
      await setEmployeePin(employeeId, pin)
      setPin('')
      setConfig((current) =>
        current ? { ...current, pin_configured: true } : current
      )

      setMessage(
        selectedIsManager
          ? 'تم حفظ PIN دخول المدير بنجاح. أصبح بإمكانه استخدام كود المتجر مع هذا الرمز للدخول إلى لوحة المدير.'
          : 'تم حفظ PIN الموظف بنجاح'
      )
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذر حفظ PIN'
      )
    } finally {
      setSaving(false)
    }
  }

  async function savePermissions() {
    if (!employeeId) {
      setError('اختر الموظف أولًا')
      return
    }

    setSaving(true)
    setError('')
    setMessage('')

    try {
      await saveEmployeeAccessConfig(employeeId, permissions)
      setMessage('تم حفظ إعدادات الصلاحيات بنجاح')
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذر حفظ الصلاحيات'
      )
    } finally {
      setSaving(false)
    }
  }

  async function loginEmployee() {
    if (!employeeId || !sessionBranchId) {
      setError('اختر الموظف والفرع أولًا')
      return
    }

    if (!/^\d{6,12}$/.test(pin)) {
      setError('أدخل PIN الموظف المكوّن من 6 إلى 12 رقمًا')
      return
    }

    setSaving(true)
    setError('')
    setMessage('')

    try {
      await startEmployeeSession({
        employeeId,
        branchId: sessionBranchId,
        pin,
      })

      setPin('')
      setMessage('تم بدء جلسة الموظف على هذا الجهاز')
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر بدء جلسة الموظف'
      )
    } finally {
      setSaving(false)
    }
  }

  async function logoutEmployee() {
    setSaving(true)
    setError('')
    setMessage('')

    try {
      await endEmployeeSession()
      setMessage('تم تسجيل خروج جلسة الموظف من هذا الجهاز')
    } catch {
      setError('تعذر تسجيل الخروج')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
        <div className="flex items-start gap-3">
          <AlertTriangle
            className="mt-1 shrink-0 text-amber-700"
            size={20}
          />
          <div className="text-sm leading-7 text-amber-900">
            <p className="font-extrabold">تنبيه مهم</p>
            إعداد PIN والصلاحيات وجلسات الموظفين متاح، لكن مفاتيح
            الصلاحيات لم تُربط بعد بكل عمليات التطبيق. لن نلغي
            الحماية القديمة قبل إكمال الربط والاختبار.
          </div>
        </div>
      </div>

      <section className="rounded-2xl border bg-white p-4 sm:p-5">
        <label className="block space-y-2 text-sm font-bold">
          اختر الموظف أو المدير
          <select
            value={employeeId}
            onChange={(event) => {
              setEmployeeId(event.target.value)
              setPin('')
              setError('')
              setMessage('')
            }}
            className="w-full rounded-xl border bg-white px-3 py-3 font-normal"
          >
            <option value="">اختر موظفًا نشطًا</option>
            {activeEmployees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.name}
                {employee.role === 'manager' ? ' — مدير المتجر' : ''}
              </option>
            ))}
          </select>
        </label>

        {activeEmployees.length === 0 && (
          <p className="mt-3 text-sm text-slate-500">
            لا يوجد موظفون نشطون حاليًا.
          </p>
        )}
      </section>

      {employeeId && (
        <>
          {loading ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border bg-white p-8 text-sm text-slate-500">
              <RefreshCw className="animate-spin" size={18} />
              جارٍ تحميل إعدادات الموظف...
            </div>
          ) : (
            <>
              <section className="space-y-4 rounded-2xl border bg-white p-4 sm:p-5">
                <div className="flex items-center gap-2">
                  <LockKeyhole className="text-teal-700" />
                  <h3 className="font-extrabold">
                    {selectedIsManager
                      ? 'PIN دخول مدير المتجر'
                      : 'رمز PIN الخاص بالموظف'}
                  </h3>
                </div>

                {selectedIsManager && (
                  <div className="rounded-xl border border-teal-200 bg-teal-50 p-4 text-sm leading-7 text-teal-900">
                    <p className="font-extrabold">
                      إعداد دخول المدير — خاص بالمالك
                    </p>
                    <p className="mt-1">
                      هذا الرمز يستخدمه المدير مع كود المتجر للدخول
                      إلى لوحة المدير المستقلة، دون الحاجة إلى
                      البريد الإلكتروني أو كلمة مرور المالك.
                    </p>
                    <p className="mt-1">
                      المالك وحده يستطيع تعيين هذا الرمز أو تغييره.
                      لا يمكن للمدير تغييره من لوحة المدير.
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {config?.pin_configured ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-3 py-1 font-bold text-green-700">
                      <CheckCircle2 size={15} />
                      {selectedIsManager
                        ? 'تم تعيين PIN للمدير'
                        : 'تم تعيين PIN'}
                    </span>
                  ) : (
                    <span className="rounded-full bg-amber-50 px-3 py-1 font-bold text-amber-700">
                      {selectedIsManager
                        ? 'المدير لم يحصل على PIN بعد'
                        : 'لم يتم تعيين PIN'}
                    </span>
                  )}
                </div>

                <label className="block space-y-2 text-sm font-bold">
                  {config?.pin_configured
                    ? selectedIsManager
                      ? 'تغيير PIN دخول المدير'
                      : 'تغيير PIN الموظف'
                    : selectedIsManager
                      ? 'تعيين PIN جديد للمدير'
                      : 'تعيين PIN جديد'}
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="new-password"
                    maxLength={12}
                    value={pin}
                    onChange={(event) =>
                      setPin(
                        event.target.value
                          .replace(/\D/g, '')
                          .slice(0, 12)
                      )
                    }
                    placeholder="من 6 إلى 12 رقمًا"
                    className="w-full rounded-xl border px-3 py-3 text-left tracking-widest"
                    dir="ltr"
                  />
                </label>

                <button
                  type="button"
                  onClick={savePin}
                  disabled={saving || !pin}
                  className="flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-3 text-sm font-bold text-white disabled:opacity-50"
                >
                  <Save size={17} />
                  {config?.pin_configured
                    ? 'حفظ PIN الجديد'
                    : 'تعيين PIN'}
                </button>

                {selectedIsManager && (
                  <p className="text-xs leading-6 text-slate-500">
                    بعد الحفظ، يستخدم المدير كود المتجر ورمز PIN
                    الجديد من صفحة دخول المدير.
                  </p>
                )}
              </section>

              <section className="space-y-4 rounded-2xl border bg-white p-4 sm:p-5">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="text-teal-700" />
                  <h3 className="font-extrabold">
                    صلاحيات {selectedIsManager ? 'المدير' : 'الموظف'}
                  </h3>
                </div>

                <p className="text-sm leading-6 text-slate-500">
                  حدد الأقسام المسموح باستخدامها، ثم اختر هل
                  الصلاحية تشمل كل الفروع المعيّنة أم فروعًا محددة.
                </p>

                {PERMISSION_DEFINITIONS.map((definition) => {
                  const permission = permissions.find(
                    (item) => item.permission_key === definition.key
                  )

                  if (!permission) return null

                  return (
                    <div
                      key={definition.key}
                      className="space-y-3 rounded-xl border p-4"
                    >
                      <label className="flex cursor-pointer items-start gap-3">
                        <input
                          type="checkbox"
                          checked={permission.allowed}
                          onChange={(event) =>
                            updatePermission(definition.key, {
                              allowed: event.target.checked,
                            })
                          }
                          className="mt-1 h-4 w-4 accent-teal-700"
                        />

                        <span className="min-w-0">
                          <span className="block text-sm font-extrabold">
                            {definition.title}
                          </span>
                          <span className="mt-1 block text-xs leading-5 text-slate-500">
                            {definition.description}
                          </span>
                        </span>
                      </label>

                      {permission.allowed && (
                        <div className="space-y-3 border-t pt-3">
                          <p className="text-xs font-bold text-slate-600">
                            نطاق الفروع
                          </p>

                          <div className="flex flex-wrap gap-4 text-sm">
                            <label className="flex items-center gap-2">
                              <input
                                type="radio"
                                checked={
                                  permission.branch_scope === 'all_assigned'
                                }
                                onChange={() =>
                                  updatePermission(definition.key, {
                                    branch_scope: 'all_assigned',
                                    branch_ids: [],
                                  })
                                }
                                className="accent-teal-700"
                              />
                              كل الفروع المعيّنة
                            </label>

                            <label className="flex items-center gap-2">
                              <input
                                type="radio"
                                checked={
                                  permission.branch_scope === 'selected'
                                }
                                onChange={() =>
                                  updatePermission(definition.key, {
                                    branch_scope: 'selected',
                                  })
                                }
                                className="accent-teal-700"
                              />
                              فروع محددة
                            </label>
                          </div>

                          {permission.branch_scope === 'selected' && (
                            <div className="space-y-2 rounded-lg bg-slate-50 p-3">
                              {employeeBranches.length === 0 ? (
                                <p className="text-xs text-amber-700">
                                  لا توجد فروع نشطة معيّنة لهذا الموظف.
                                </p>
                              ) : (
                                employeeBranches.map((branch) => (
                                  <label
                                    key={branch.id}
                                    className="flex items-center gap-2 text-sm"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={permission.branch_ids.includes(
                                        branch.id
                                      )}
                                      onChange={() =>
                                        togglePermissionBranch(
                                          definition.key,
                                          branch.id
                                        )
                                      }
                                      className="accent-teal-700"
                                    />
                                    <Building2
                                      size={15}
                                      className="text-slate-400"
                                    />
                                    {branch.name}
                                  </label>
                                ))
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}

                <button
                  type="button"
                  onClick={savePermissions}
                  disabled={saving || loading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-3 font-bold text-white disabled:opacity-50"
                >
                  <Save size={17} />
                  حفظ صلاحيات {selectedIsManager ? 'المدير' : 'الموظف'}
                </button>
              </section>

              {!selectedIsManager && (
                <section className="space-y-4 rounded-2xl border bg-white p-4 sm:p-5">
                  <div className="flex items-center gap-2">
                    <LogIn className="text-teal-700" />
                    <h3 className="font-extrabold">
                      بدء جلسة الموظف
                    </h3>
                  </div>

                  <p className="text-sm leading-6 text-slate-500">
                    يبدأ الموظف جلسته على هذا الجهاز باستخدام PIN
                    الخاص به والفرع الذي سيعمل عليه.
                  </p>

                  <label className="block space-y-2 text-sm font-bold">
                    فرع العمل
                    <select
                      value={sessionBranchId}
                      onChange={(event) =>
                        setSessionBranchId(event.target.value)
                      }
                      className="w-full rounded-xl border bg-white px-3 py-3 font-normal"
                    >
                      <option value="">اختر الفرع</option>
                      {employeeBranches.map((branch) => (
                        <option key={branch.id} value={branch.id}>
                          {branch.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-2 text-sm font-bold">
                    PIN الموظف
                    <input
                      type="password"
                      inputMode="numeric"
                      autoComplete="current-password"
                      maxLength={12}
                      value={pin}
                      onChange={(event) =>
                        setPin(
                          event.target.value
                            .replace(/\D/g, '')
                            .slice(0, 12)
                        )
                      }
                      placeholder="أدخل PIN الموظف"
                      className="w-full rounded-xl border px-3 py-3 text-left tracking-widest"
                      dir="ltr"
                    />
                  </label>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={loginEmployee}
                      disabled={saving || !config?.pin_configured}
                      className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
                    >
                      <LogIn size={17} />
                      بدء جلسة الموظف
                    </button>

                    <button
                      type="button"
                      onClick={logoutEmployee}
                      disabled={saving}
                      className="flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-bold text-slate-700 disabled:opacity-50"
                    >
                      <LogOut size={17} />
                      تسجيل الخروج
                    </button>
                  </div>
                </section>
              )}
            </>
          )}
        </>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">
          {error}
        </div>
      )}

      {message && (
        <div className="rounded-xl border border-green-200 bg-green-50 p-3 text-sm font-semibold text-green-700">
          {message}
        </div>
      )}
    </div>
  )
}