
'use server'

import { revalidatePath } from 'next/cache'
import { requireRedaContext } from '@/lib/reda-scope'
import { requireStorePinSession } from '@/lib/store-section-pin'

export type StoreSettingsInput = {
  storeId: string
  address?: string
  logoUrl?: string
  invoicePrefix: string
  nextInvoiceNumber: number
  printFormat: string
  paperSize: string
  rtl: boolean
  currency: string
  taxEnabled: boolean
  taxRate?: number | null
}

export async function saveStoreSettingsProtected(
  input: StoreSettingsInput
): Promise<void> {
  const context = await requireRedaContext(['owner'])

  if (input.storeId !== context.storeId) {
    throw new Error('STORE_ACCESS_DENIED')
  }

  // التحقق من جلسة Owner PIN والحصول على بصمتها
  const tokenHash = await requireStorePinSession(
    context,
    'owner'
  )

  const invoicePrefix = input.invoicePrefix?.trim()
  const nextInvoiceNumber = Number(input.nextInvoiceNumber)

  const taxRate =
    input.taxRate === undefined || input.taxRate === null
      ? null
      : Number(input.taxRate)

  if (!invoicePrefix) {
    throw new Error('INVOICE_PREFIX_REQUIRED')
  }

  if (
    !Number.isSafeInteger(nextInvoiceNumber) ||
    nextInvoiceNumber < 1
  ) {
    throw new Error('INVALID_NEXT_INVOICE_NUMBER')
  }

  if (
    taxRate !== null &&
    (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100)
  ) {
    throw new Error('INVALID_TAX_RATE')
  }

  const { error } = await context.supabase.rpc(
    'dokkan_upsert_store_settings_protected',
    {
      p_store_id: context.storeId,
      p_address: input.address?.trim() || null,
      p_logo_url: input.logoUrl?.trim() || null,
      p_invoice_prefix: invoicePrefix,
      p_next_invoice_number: nextInvoiceNumber,
      p_print_format: input.printFormat,
      p_paper_size: input.paperSize,
      p_rtl: input.rtl,
      p_currency: input.currency,
      p_tax_enabled: input.taxEnabled,
      p_tax_rate: taxRate,
      p_token_hash: tokenHash,
    }
  )

  if (error) {
    throw new Error('STORE_SETTINGS_SAVE_FAILED')
  }

  revalidatePath('/settings')
}
