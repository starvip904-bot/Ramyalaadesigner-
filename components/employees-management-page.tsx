'use client'

import { useMemo, useState } from 'react'
import {
  Plus,
  Search,
  Pencil,
  UserCheck,
  UserX,
  Users,
  X,
  CalendarDays,
  UsersRound,
  Building2,
  Check,
} from 'lucide-react'
import {
  createEmployee,
  updateEmployee,
  setEmployeeStatus,
} from '@/app/actions/employees'
import EmployeeMonthlyAttendancePanel from '@/components/employee-monthly-attendance-panel'

type EmployeeRole = 'manager' | 'cashier' | 'stock_manager' | 'viewer'
type EmployeeStatus = 'active' | 'inactive'
type PageTab = 'employees' | 'attendance'

type Employee = {
  id: string
  name: string
  phone: string | null
  role: EmployeeRole
  status: EmployeeStatus
  branch_id: string | null
  branch_ids?: string[]
  created_at: string
  updated_at: string
}

type Branch = {
  id: string
  name: string
  status: string
}

type Props = {
  storeId: string
  initialEmployees: Employee[]
  branches: Branch[]
  isManager?: boolean
}

const roleLabels: Record<EmployeeRole, string> = {
  manager: 'مدير',
  cashier: 'كاشير',
  stock_manager: 'مسؤول مخزون',
  viewer: 'مشاهد',
}

const emptyForm = {
  name: '',
  phone: '',
  role: 'cashier' as EmployeeRole,
  branchIds: [] as string[],
}

export default function EmployeesManagementPage({
  initialEmployees,
  branches,
  isManager = false,
}: Props) {
  const [employees, setEmployees] = useState(initialEmployees)
  const [query, setQuery] = useState('')
  const [modal, setModal] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [activeTab, setActiveTab] = useState<PageTab>('employees')

  const activeBranches = useMemo(
    () => branches.filter((branch) => branch.status === 'active'),
    [branches]
  )

  const filteredEmployees = useMemo(() => {
    const search = query.trim().toLowerCase()

    if (!search) return employees

    return employees.filter((employee) => {
      const assignedIds =
        employee.branch_ids?.length
          ? employee.branch_ids
          : employee.branch_id
            ? [employee.branch_id]
            : []

      const branchNames = branches
        .filter((branch) => assignedIds.includes(branch.id))
        .map((branch) => branch.name)
        .join(' ')

      return `${employee.name} ${employee.phone || ''} ${branchNames} ${
        roleLabels[employee.role]
      }`
        .toLowerCase()
        .includes(search)
    })
  }, [employees, query, branches])

  function getEmployeeBranchIds(employee: Employee) {
    if (Array.isArray(employee.branch_ids)) {
      return employee.branch_ids
    }

    return employee.branch_id ? [employee.branch_id] : []
  }

  function getEmployeeBranchNames(employee: Employee) {
    const ids = getEmployeeBranchIds(employee)

    const names = branches
      .filter((branch) => ids.includes(branch.id))
      .map((branch) => branch.name)

    return names.length ? names : ['غير محدد']
  }

  function openAdd() {
    if (isManager) return

    setEditingId(null)
    setForm(emptyForm)
    setError('')
    setModal(true)
  }

  function openEdit(employee: Employee) {
    setEditingId(employee.id)

    setForm({
      name: employee.name,
      phone: employee.phone || '',
      role: employee.role,
      branchIds: getEmployeeBranchIds(employee),
    })

    setError('')
    setModal(true)
  }

  function toggleBranch(branchId: string) {
    setForm((current) => {
      const exists = current.branchIds.includes(branchId)

      return {
        ...current,
        branchIds: exists
          ? current.branchIds.filter((id) => id !== branchId)
          : [...current.branchIds, branchId],
      }
    })
  }

  async function saveEmployee(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')

    if (form.name.trim().length < 2) {
      setError('اكتب اسم الموظف بشكل صحيح')
      return
    }

    if (form.phone.trim().length > 40) {
      setError('رقم الهاتف أطول من المسموح')
      return
    }

    if (!editingId && form.branchIds.length === 0) {
      setError('اختر فرعًا واحدًا على الأقل للموظف')
      return
    }

    setLoading(true)

    try {
      if (editingId) {
        if (isManager) {
          await updateEmployee(editingId, {
            name: form.name.trim(),
            phone: form.phone.trim() || undefined,
          })
        } else {
          await updateEmployee(editingId, {
            name: form.name.trim(),
            phone: form.phone.trim() || undefined,
            role: form.role,
            branchIds: form.branchIds,
          })
        }
      } else {
        await createEmployee({
          name: form.name.trim(),
          phone: form.phone.trim() || undefined,
          role: form.role,
          branchIds: form.branchIds,
        })
      }

      window.location.reload()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'حدث خطأ أثناء حفظ الموظف'
      )
      setLoading(false)
    }
  }

  async function toggleStatus(employee: Employee) {
    if (isManager) return

    const nextStatus: EmployeeStatus =
      employee.status === 'active' ? 'inactive' : 'active'

    const confirmed = window.confirm(
      nextStatus === 'inactive'
        ? 'هل تريد إيقاف هذا الموظف؟'
        : 'هل تريد إعادة تفعيل هذا الموظف؟'
    )

    if (!confirmed) return

    setError('')
    setLoading(true)

    try {
      await setEmployeeStatus(employee.id, nextStatus)

      setEmployees((current) =>
        current.map((item) =>
          item.id === employee.id
            ? { ...item, status: nextStatus }
            : item
        )
      )
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'تعذر تحديث حالة الموظف'
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-6" dir="rtl">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-2xl font-extrabold">
            الموظفون والحضور
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            إدارة بيانات الموظفين وتوزيعهم على الفروع ومتابعة الحضور الشهري
          </p>
        </div>

        {activeTab === 'employees' && !isManager && (
          <button
            type="button"
            onClick={openAdd}
            className="flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-3 text-sm font-bold text-white transition hover:bg-teal-800"
          >
            <Plus size={18} />
            إضافة موظف
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 rounded-2xl border bg-white p-2">
        <button
          type="button"
          onClick={() => {
            setActiveTab('employees')
            setError('')
          }}
          className={`flex items-center justify-center gap-2 rounded-xl px-3 py-3 text-sm font-bold transition ${
            activeTab === 'employees'
              ? 'bg-teal-700 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <UsersRound size={18} />
          إدارة الموظفين
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('attendance')
            setError('')
          }}
          className={`flex items-center justify-center gap-2 rounded-xl px-3 py-3 text-sm font-bold transition ${
            activeTab === 'attendance'
              ? 'bg-teal-700 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <CalendarDays size={18} />
          الحضور الشهري
        </button>
      </div>

      {activeTab === 'attendance' ? (
        <EmployeeMonthlyAttendancePanel
          employees={employees}
          branches={branches}
        />
      ) : (
        <div className="space-y-6">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-7 text-amber-800">
            الأدوار المعروضة هنا للتنظيم وتحديد طبيعة عمل الموظف فقط.
            لا يتم إنشاء حساب دخول للموظف ولا تمنحه هذه البيانات حسابًا
            مستقلًا للدخول إلى النظام.
          </div>

          {isManager && (
            <div className="rounded-xl border border-teal-200 bg-teal-50 p-4 text-sm leading-7 text-teal-800">
              يمكنك تعديل أسماء الموظفين وأرقام هواتفهم ضمن الفروع
              المسموح لك بإدارتها. تغيير الأدوار وتعيينات الفروع متاح
              لصاحب المتجر أو المسؤول فقط.
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">
              {error}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border bg-white p-4">
              <Users className="mb-3 text-teal-700" />
              <p className="text-sm text-slate-500">
                إجمالي الموظفين
              </p>
              <p className="mt-1 text-2xl font-extrabold">
                {employees.length}
              </p>
            </div>

            <div className="rounded-2xl border bg-white p-4">
              <UserCheck className="mb-3 text-green-600" />
              <p className="text-sm text-slate-500">
                موظفون نشطون
              </p>
              <p className="mt-1 text-2xl font-extrabold">
                {employees.filter((item) => item.status === 'active').length}
              </p>
            </div>

            <div className="rounded-2xl border bg-white p-4">
              <UserX className="mb-3 text-red-500" />
              <p className="text-sm text-slate-500">
                موظفون متوقفون
              </p>
              <p className="mt-1 text-2xl font-extrabold">
                {employees.filter((item) => item.status === 'inactive').length}
              </p>
            </div>
          </div>

          <section className="rounded-2xl border bg-white p-4 sm:p-5">
            <label className="flex items-center gap-3 rounded-xl border px-3 py-3">
              <Search size={18} className="text-slate-400" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="ابحث باسم الموظف أو الهاتف أو الفرع..."
                className="w-full bg-transparent text-sm outline-none"
              />
            </label>

            <div className="mt-5 space-y-3">
              {filteredEmployees.map((employee) => {
                const employeeBranches = getEmployeeBranchNames(employee)

                return (
                  <div
                    key={employee.id}
                    className="flex flex-col justify-between gap-4 rounded-xl border p-4 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0">
                      <p className="font-extrabold">
                        {employee.name}
                      </p>

                      <p className="mt-1 text-sm text-slate-500">
                        {employee.phone || 'لا يوجد هاتف'}
                      </p>

                      <div className="mt-2 flex flex-wrap gap-2 text-xs">
                        <span className="rounded-full bg-teal-50 px-3 py-1 font-bold text-teal-800">
                          {roleLabels[employee.role]}
                        </span>

                        {employeeBranches.map((branchName) => (
                          <span
                            key={`${employee.id}-${branchName}`}
                            className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-slate-700"
                          >
                            <Building2 size={12} />
                            {branchName}
                          </span>
                        ))}

                        <span
                          className={`rounded-full px-3 py-1 font-bold ${
                            employee.status === 'active'
                              ? 'bg-green-50 text-green-700'
                              : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {employee.status === 'active'
                            ? 'نشط'
                            : 'متوقف'}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 gap-2">
                      <button
                        type="button"
                        onClick={() => openEdit(employee)}
                        disabled={loading}
                        className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-bold transition hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Pencil size={16} />
                        تعديل
                      </button>

                      {!isManager && (
                        <button
                          type="button"
                          onClick={() => toggleStatus(employee)}
                          disabled={loading}
                          className="rounded-lg border px-3 py-2 text-sm font-bold transition hover:bg-slate-50 disabled:opacity-50"
                        >
                          {employee.status === 'active'
                            ? 'إيقاف'
                            : 'تفعيل'}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}

              {filteredEmployees.length === 0 && (
                <div className="py-12 text-center text-sm text-slate-400">
                  لا يوجد موظفون مطابقون للبحث
                </div>
              )}
            </div>
          </section>

          {modal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/40 p-4">
              <form
                onSubmit={saveEmployee}
                className="my-auto w-full max-w-lg space-y-4 rounded-2xl bg-white p-5 shadow-xl"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-extrabold">
                    {editingId
                      ? 'تعديل بيانات الموظف'
                      : 'إضافة موظف جديد'}
                  </h3>

                  <button
                    type="button"
                    onClick={() => setModal(false)}
                    aria-label="إغلاق"
                    className="rounded-lg p-1 hover:bg-slate-100"
                  >
                    <X />
                  </button>
                </div>

                <label className="block space-y-2 text-sm font-bold">
                  اسم الموظف
                  <input
                    required
                    minLength={2}
                    maxLength={120}
                    value={form.name}
                    onChange={(event) =>
                      setForm({ ...form, name: event.target.value })
                    }
                    className="w-full rounded-xl border px-3 py-3 font-normal"
                    placeholder="اسم الموظف"
                  />
                </label>

                <label className="block space-y-2 text-sm font-bold">
                  رقم الهاتف (اختياري)
                  <input
                    maxLength={40}
                    value={form.phone}
                    onChange={(event) =>
                      setForm({ ...form, phone: event.target.value })
                    }
                    className="w-full rounded-xl border px-3 py-3 font-normal"
                    placeholder="رقم الهاتف"
                  />
                </label>

                {!isManager && (
                  <>
                    <label className="block space-y-2 text-sm font-bold">
                      طبيعة العمل
                      <select
                        value={form.role}
                        onChange={(event) =>
                          setForm({
                            ...form,
                            role: event.target.value as EmployeeRole,
                          })
                        }
                        className="w-full rounded-xl border px-3 py-3 font-normal"
                      >
                        <option value="cashier">كاشير</option>
                        <option value="stock_manager">مسؤول مخزون</option>
                        <option value="manager">مدير</option>
                        <option value="viewer">مشاهد</option>
                      </select>
                    </label>

                    <div className="space-y-3">
                      <div>
                        <p className="text-sm font-bold">
                          الفروع المعيّن لها الموظف
                        </p>
                        <p className="mt-1 text-xs leading-6 text-slate-500">
                          يمكنك اختيار فرع واحد أو عدة فروع. سيُسمح
                          بتسجيل حضور الموظف في أحد الفروع المعيّنة له.
                        </p>
                      </div>

                      {activeBranches.length === 0 ? (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                          لا توجد فروع نشطة متاحة حاليًا.
                        </div>
                      ) : (
                        <div className="max-h-52 space-y-2 overflow-y-auto rounded-xl border p-3">
                          {activeBranches.map((branch) => {
                            const checked = form.branchIds.includes(branch.id)

                            return (
                              <label
                                key={branch.id}
                                className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border p-3 transition ${
                                  checked
                                    ? 'border-teal-300 bg-teal-50'
                                    : 'border-slate-100 hover:bg-slate-50'
                                }`}
                              >
                                <span className="flex items-center gap-2 text-sm font-semibold">
                                  <Building2
                                    size={17}
                                    className={
                                      checked
                                        ? 'text-teal-700'
                                        : 'text-slate-400'
                                    }
                                  />
                                  {branch.name}
                                </span>

                                <span
                                  className={`flex h-5 w-5 items-center justify-center rounded-md border ${
                                    checked
                                      ? 'border-teal-700 bg-teal-700 text-white'
                                      : 'border-slate-300 bg-white'
                                  }`}
                                >
                                  {checked && <Check size={14} />}
                                </span>

                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleBranch(branch.id)}
                                  className="sr-only"
                                />
                              </label>
                            )
                          })}
                        </div>
                      )}

                      <p className="text-xs font-bold text-teal-800">
                        الفروع المختارة: {form.branchIds.length}
                      </p>
                    </div>
                  </>
                )}

                {isManager && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm leading-6 text-slate-600">
                    تعديل الاسم ورقم الهاتف فقط. لا يمكنك تغيير طبيعة
                    العمل أو الفروع المعيّن لها الموظف.
                  </div>
                )}

                {error && (
                  <p className="text-sm font-bold text-red-600">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-xl bg-teal-700 px-4 py-3 font-bold text-white transition hover:bg-teal-800 disabled:opacity-50"
                >
                  {loading ? 'جارٍ الحفظ...' : 'حفظ البيانات'}
                </button>
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  )
}