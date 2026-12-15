import 'server-only'

import { requireRedaContext } from '@/lib/reda-scope'

export async function getEmployeesPageData() {
  const context = await requireRedaContext([
    'owner',
    'admin',
    'manager',
  ])

  const isManager = context.membership.role === 'manager'

  const [
    employeesResult,
    branchesResult,
    managerBranchesResult,
  ] = await Promise.all([
    context.supabase
      .from('dokkan_employees')
      .select(`
        id,
        name,
        phone,
        role,
        status,
        branch_id,
        created_at,
        updated_at
      `)
      .eq('store_id', context.storeId)
      .order('created_at', { ascending: false }),

    context.supabase
      .from('dokkan_branches')
      .select('id, name, status')
      .eq('store_id', context.storeId)
      .order('created_at', { ascending: true }),

    isManager
      ? context.supabase
          .from('dokkan_member_branches')
          .select('branch_id')
          .eq('store_id', context.storeId)
          .eq('member_id', context.membership.id)
      : Promise.resolve({
          data: [],
          error: null,
        }),
  ])

  if (employeesResult.error) {
    console.error(
      '[Employees] Load failed:',
      employeesResult.error.code
    )
    throw new Error('تعذر تحميل الموظفين')
  }

  if (branchesResult.error) {
    console.error(
      '[Employees] Branches load failed:',
      branchesResult.error.code
    )
    throw new Error('تعذر تحميل الفروع')
  }

  if (managerBranchesResult.error) {
    console.error(
      '[Employees] Manager branches load failed:',
      managerBranchesResult.error.code
    )
    throw new Error('تعذر التحقق من فروع المدير')
  }

  const employees = employeesResult.data ?? []
  const allBranches = branchesResult.data ?? []

  const managerBranchIds = new Set(
    (managerBranchesResult.data ?? []).map(
      (assignment) => assignment.branch_id
    )
  )

  const visibleBranches = isManager
    ? allBranches.filter((branch) =>
        managerBranchIds.has(branch.id)
      )
    : allBranches

  const branchIdsByEmployee = new Map<string, string[]>()

  if (employees.length > 0) {
    const employeeIds = employees.map(
      (employee) => employee.id
    )

    const {
      data: assignments,
      error: assignmentsError,
    } = await context.supabase
      .from('dokkan_employee_branches')
      .select('employee_id, branch_id')
      .eq('store_id', context.storeId)
      .in('employee_id', employeeIds)

    if (assignmentsError) {
      console.error(
        '[Employees] Branch assignments load failed:',
        assignmentsError.code
      )
      throw new Error('تعذر تحميل تعيينات فروع الموظفين')
    }

    for (const assignment of assignments ?? []) {
      const current =
        branchIdsByEmployee.get(assignment.employee_id) ?? []

      if (!current.includes(assignment.branch_id)) {
        current.push(assignment.branch_id)
      }

      branchIdsByEmployee.set(
        assignment.employee_id,
        current
      )
    }
  }

  const employeesWithAssignments = employees.map((employee) => {
    const assignedBranchIds =
      branchIdsByEmployee.get(employee.id) ??
      (employee.branch_id ? [employee.branch_id] : [])

    const visibleAssignedBranchIds = isManager
      ? assignedBranchIds.filter((branchId) =>
          managerBranchIds.has(branchId)
        )
      : assignedBranchIds

    const visiblePrimaryBranchId =
      isManager &&
      employee.branch_id &&
      !managerBranchIds.has(employee.branch_id)
        ? null
        : employee.branch_id

    return {
      ...employee,
      branch_id: visiblePrimaryBranchId,
      branch_ids: visibleAssignedBranchIds,
    }
  })

  // الحماية الأساسية: لا نعيد للمدير أي موظف
  // ليس معيّنًا في فرع واحد على الأقل من فروعه.
  const visibleEmployees = isManager
    ? employeesWithAssignments.filter((employee) =>
        employee.branch_ids.some((branchId) =>
          managerBranchIds.has(branchId)
        )
      )
    : employeesWithAssignments

  return {
    storeId: context.storeId,
    employees: visibleEmployees,
    branches: visibleBranches,
  }
}