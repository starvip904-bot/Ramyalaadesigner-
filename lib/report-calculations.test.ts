import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateReturnRevenueAdjustments } from './report-calculations.ts'

test('refunds reduce revenue by cash refund and customer balance credit', () => {
  const result = calculateReturnRevenueAdjustments([
    {
      return_type: 'refund',
      refund_amount: '20.50',
      applied_to_balance: '9.50',
      exchange_difference: null,
      exchange_difference_direction: null,
    },
  ])

  assert.deepEqual(result, {
    refundsTotal: 30,
    exchangeNet: 0,
    exchangeEventsWithoutHistoricalCost: 0,
  })
})

test('customer-paid exchange difference increases net sales', () => {
  const result = calculateReturnRevenueAdjustments([
    {
      return_type: 'exchange',
      refund_amount: 0,
      applied_to_balance: 0,
      exchange_difference: '15.00',
      exchange_difference_direction: 'customer_pays',
    },
  ])

  assert.deepEqual(result, {
    refundsTotal: 0,
    exchangeNet: 15,
    exchangeEventsWithoutHistoricalCost: 1,
  })
})

test('customer-refunded exchange difference decreases net sales', () => {
  const result = calculateReturnRevenueAdjustments([
    {
      return_type: 'exchange',
      refund_amount: 0,
      applied_to_balance: 0,
      exchange_difference: 12,
      exchange_difference_direction: 'customer_refund',
    },
  ])

  assert.deepEqual(result, {
    refundsTotal: 0,
    exchangeNet: -12,
    exchangeEventsWithoutHistoricalCost: 1,
  })
})

test('even exchanges and unknown return types do not change revenue', () => {
  const result = calculateReturnRevenueAdjustments([
    {
      return_type: 'exchange',
      refund_amount: 0,
      applied_to_balance: 0,
      exchange_difference: 0,
      exchange_difference_direction: 'even',
    },
    {
      return_type: 'unknown',
      refund_amount: 500,
      applied_to_balance: 0,
      exchange_difference: null,
      exchange_difference_direction: null,
    },
  ])

  assert.deepEqual(result, {
    refundsTotal: 0,
    exchangeNet: 0,
    exchangeEventsWithoutHistoricalCost: 1,
  })
})
