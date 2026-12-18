export const STORE_FINANCIAL_ROLES = [
  'owner',
  'admin',
  'manager',
] as const

export function canViewStoreFinancials(
  role: string | null | undefined
) {
  return STORE_FINANCIAL_ROLES.some(
    (allowedRole) => allowedRole === role
  )
}

export function assertAssignedBranch(
  branchId: string,
  accessibleBranchIds: readonly string[] | null
) {
  if (
    accessibleBranchIds !== null &&
    !accessibleBranchIds.includes(branchId)
  ) {
    throw new Error('BRANCH_ACCESS_DENIED')
  }

  return branchId
}

export function assertStoreRole(
  role: string | null | undefined,
  allowedRoles: readonly string[]
) {
  if (!role || !allowedRoles.includes(role)) {
    throw new Error('STORE_ROLE_DENIED')
  }

  return role
}

export function assertStoreScope(
  requestedStoreId: string | null | undefined,
  currentStoreId: string | null | undefined
) {
  if (!currentStoreId) {
    throw new Error('STORE_CONTEXT_REQUIRED')
  }

  if (!requestedStoreId) {
    throw new Error('STORE_ID_REQUIRED')
  }

  if (requestedStoreId !== currentStoreId) {
    throw new Error('STORE_ACCESS_DENIED')
  }

  return currentStoreId
}

export function requireStoreScope(
  requestedStoreId: string | null | undefined,
  currentStoreId: string | null | undefined
) {
  return assertStoreScope(requestedStoreId, currentStoreId)
}
