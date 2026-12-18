import { strict as assert } from 'node:assert'

import {
  assertAssignedBranch,
  assertStoreRole,
  assertStoreScope,
  canViewStoreFinancials,
  requireStoreScope,
} from './reda-scope-guards.ts'

assert.equal(canViewStoreFinancials('owner'), true)
assert.equal(canViewStoreFinancials('admin'), true)
assert.equal(canViewStoreFinancials('manager'), true)
assert.equal(canViewStoreFinancials('cashier'), false)
assert.equal(canViewStoreFinancials('stock_manager'), false)
assert.equal(canViewStoreFinancials('viewer'), false)
assert.equal(canViewStoreFinancials(null), false)

assert.equal(assertStoreRole('owner', ['owner', 'admin']), 'owner')
assert.equal(assertStoreRole('manager', ['owner', 'admin', 'manager']), 'manager')
assert.throws(() => assertStoreRole('cashier', ['owner', 'admin', 'manager']), /STORE_ROLE_DENIED/)
assert.throws(() => assertStoreRole(null, ['owner', 'admin', 'manager']), /STORE_ROLE_DENIED/)

const branchA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const branchB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
assert.equal(assertAssignedBranch(branchA, [branchA]), branchA)
assert.equal(assertAssignedBranch(branchA, null), branchA)
assert.throws(
  () => assertAssignedBranch(branchB, [branchA]),
  /BRANCH_ACCESS_DENIED/
)
const storeA = '11111111-1111-4111-8111-111111111111'
const storeB = '22222222-2222-4222-8222-222222222222'

assert.equal(
  assertStoreScope(storeA, storeA),
  storeA
)

assert.equal(
  requireStoreScope(storeB, storeB),
  storeB
)

assert.throws(
  () => assertStoreScope(storeA, storeB),
  /STORE_ACCESS_DENIED/
)

assert.throws(
  () => assertStoreScope(storeA, null),
  /STORE_CONTEXT_REQUIRED/
)

assert.throws(
  () => assertStoreScope(null, storeA),
  /STORE_ID_REQUIRED/
)

assert.throws(
  () => requireStoreScope(storeB, storeA),
  /STORE_ACCESS_DENIED/
)

console.log('Tenant scope guard tests passed')
