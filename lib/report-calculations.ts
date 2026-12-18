export type ReturnRevenueRow = {
  return_type: string
  refund_amount: number | string | null
  applied_to_balance: number | string | null
  exchange_difference: number | string | null
  exchange_difference_direction: string | null
}

function finiteAmount(value: number | string | null | undefined) {
  const amount = Number(value ?? 0)
  return Number.isFinite(amount) ? amount : 0
}

export function calculateReturnRevenueAdjustments(
  rows: ReturnRevenueRow[]
) {
  return rows.reduce(
    (totals, row) => {
      if (row.return_type === 'exchange') {
        totals.exchangeEventsWithoutHistoricalCost += 1
        const difference = Math.abs(
          finiteAmount(row.exchange_difference)
        )

        if (row.exchange_difference_direction === 'customer_pays') {
          totals.exchangeNet += difference
        } else if (
          row.exchange_difference_direction === 'customer_refund'
        ) {
          totals.exchangeNet -= difference
        }

        return totals
      }

      if (row.return_type === 'refund') {
        totals.refundsTotal +=
          finiteAmount(row.refund_amount) +
          finiteAmount(row.applied_to_balance)
      }

      return totals
    },
    {
      refundsTotal: 0,
      exchangeNet: 0,
      exchangeEventsWithoutHistoricalCost: 0,
    }
  )
}
