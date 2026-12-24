
'use server'

import { revalidatePath } from 'next/cache'
import { requireRedaContext } from '@/lib/reda-scope'
import { requireStorePinSession } from '@/lib/store-section-pin'

type SavePhase =
  | 'AUTH'
  | 'TENANT_CONTEXT'
  | 'MEMBERSHIP'
  | 'RPC'
  | 'REFRESH_LIST'

type CustomerSaveResult =
  | { ok: true; id: string; diagnosticId: string }
  | { ok: false; diagnosticId: string; message: string }

export type SupplierSaveResult =
  | { ok: true; id: string }
  | {
      ok: false
      code: 'PIN_REQUIRED' | 'SAVE_FAILED'
      message: string
    }

class PhaseError extends Error {
  constructor(
    public readonly phase: SavePhase,
    message: string
  ) {
    super(message)
  }
}

function getErrorDigest(error: unknown) {
  if (
    error &&
    typeof error === 'object' &&
    'digest' in error
  ) {
    return String(error.digest)
  }

  return undefined
}

function createDiagnosticId() {
  return `cust-${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`
}

function toSafeMessage(error: unknown) {
  if (
    error instanceof Error &&
    error.message.includes('not authorized')
  ) {
    return 'ليس لديك صلاحية تنفيذ هذه العملية'
  }

  if (
    error instanceof Error &&
    (
      error.message.includes('invalid customer') ||
      error.message.includes('invalid supplier')
    )
  ) {
    return 'تحقق من البيانات المطلوبة'
  }

  if (
    error instanceof Error &&
    (
      error.message.includes('duplicate') ||
      error.message.includes('already exists')
    )
  ) {
    return 'هذا السجل موجود بالفعل'
  }

  if (
    error instanceof PhaseError &&
    error.message === 'auth'
  ) {
    return 'انتهت جلسة الدخول، يرجى تسجيل الدخول مرة أخرى'
  }

  return 'تعذر حفظ البيانات حاليًا'
}

async function getAuthorizedStore(storeId?: string) {
  const context = await requireRedaContext()

  if (storeId && storeId !== context.storeId) {
    throw new PhaseError('MEMBERSHIP', 'not authorized')
  }

  return context
}

async function callRpc<T>(
  name: string,
  args: Record<string, unknown>,
  diagnosticId = 'phase1',
  pinType?: 'owner' | 'inventory'
) {
  const context = await getAuthorizedStore()

  let rpcArgs = args

  if (pinType) {
    const tokenHash = await requireStorePinSession(
      context,
      pinType
    )

    if (
      typeof tokenHash !== 'string' ||
      !/^[0-9a-f]{64}$/i.test(tokenHash)
    ) {
      throw new PhaseError('AUTH', 'invalid PIN session')
    }

    rpcArgs = {
      ...args,
      p_pin_token_hash: tokenHash,
    }
  }

  console.info('[v0] Phase 1 RPC start', {
    name,
    diagnosticId,
  })

  const { data, error } = await context.supabase.rpc(
    name,
    rpcArgs
  )

  if (error) {
    console.error('[v0] Phase 1 RPC failed', {
      name,
      code: error.code,
      digest: getErrorDigest(error),
      diagnosticId,
    })

    throw new PhaseError('RPC', error.message)
  }

  return data as T
}

async function assertStoreMembership(
  storeId: string,
  diagnosticId: string
) {
  console.info('[v0] Phase 1 tenant context start', {
    diagnosticId,
  })

  try {
    const context = await getAuthorizedStore(storeId)
    return context.storeId
  } catch (error) {
    console.error('[v0] Phase 1 membership failed', {
      diagnosticId,
      error:
        error instanceof Error
          ? error.name
          : 'unknown',
    })

    throw new PhaseError('MEMBERSHIP', 'not authorized')
  }
}

export async function createCustomer(input: {
  storeId: string
  name: string
  phone?: string
  address?: string
  notes?: string
}): Promise<CustomerSaveResult> {
  const diagnosticId = createDiagnosticId()

  try {
    if (!input.name.trim()) {
      return {
        ok: false,
        diagnosticId,
        message: 'أدخل اسم العميل',
      }
    }

    const storeId = await assertStoreMembership(
      input.storeId,
      diagnosticId
    )

    const id = await callRpc<string>(
      'dokkan_create_customer',
      {
        p_store_id: storeId,
        p_name: input.name.trim(),
        p_phone: input.phone ?? null,
        p_address: input.address ?? null,
        p_notes: input.notes ?? null,
      },
      diagnosticId
    )

    try {
      revalidatePath('/customers')
    } catch (error) {
      console.error('[v0] Phase 1 refresh failed', {
        digest: getErrorDigest(error),
        diagnosticId,
      })

      throw new PhaseError(
        'REFRESH_LIST',
        'refresh failed'
      )
    }

    return {
      ok: true,
      id,
      diagnosticId,
    }
  } catch (error) {
    const phase =
      error instanceof PhaseError
        ? error.phase
        : 'RPC'

    console.error('[v0] Phase 1 customer save failed', {
      phase,
      digest: getErrorDigest(error),
      diagnosticId,
    })

    return {
      ok: false,
      diagnosticId,
      message: toSafeMessage(error),
    }
  }
}

export async function updateCustomer(input: {
  id: string
  name: string
  phone?: string
  address?: string
  notes?: string
}) {
  await callRpc<void>(
    'dokkan_update_customer',
    {
      p_customer_id: input.id,
      p_name: input.name,
      p_phone: input.phone ?? null,
      p_address: input.address ?? null,
      p_notes: input.notes ?? null,
    }
  )

  revalidatePath('/customers')
}

export async function archiveCustomer(id: string) {
  await callRpc<void>(
    'dokkan_archive_customer',
    {
      p_customer_id: id,
    }
  )

  revalidatePath('/customers')
}

/**
 * النسخة الجديدة التي ترجع نتيجة واضحة للواجهة،
 * وتسمح بإظهار PIN المخزون دون الاعتماد على التقاط
 * الخطأ في المتصفح.
 */
export async function createSupplierWithPinResult(input: {
  storeId: string
  name: string
  phone?: string
  address?: string
  notes?: string
}): Promise<SupplierSaveResult> {
  try {
    const name = input.name.trim()

    if (!name) {
      return {
        ok: false,
        code: 'SAVE_FAILED',
        message: 'اسم المورد مطلوب',
      }
    }

    const storeId = await assertStoreMembership(
      input.storeId,
      'create-supplier'
    )

    const id = await callRpc<string>(
      'dokkan_create_supplier',
      {
        p_store_id: storeId,
        p_name: name,
        p_phone: input.phone ?? null,
        p_address: input.address ?? null,
        p_notes: input.notes ?? null,
      },
      'create-supplier',
      'inventory'
    )

    revalidatePath('/suppliers')
    revalidatePath('/purchases')

    return {
      ok: true,
      id,
    }
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'STORE_PIN_REQUIRED'
    ) {
      return {
        ok: false,
        code: 'PIN_REQUIRED',
        message: 'يلزم إدخال PIN المخزون لاستكمال إضافة المورد.',
      }
    }

    console.error('[v0] Phase 1 supplier save failed', {
      phase:
        error instanceof PhaseError
          ? error.phase
          : 'RPC',
      digest: getErrorDigest(error),
    })

    return {
      ok: false,
      code: 'SAVE_FAILED',
      message: toSafeMessage(error),
    }
  }
}

/**
 * النسخة القديمة متوافقة مع الصفحات الأخرى التي
 * تنتظر رقم المورد مباشرة.
 */
export async function createSupplier(input: {
  storeId: string
  name: string
  phone?: string
  address?: string
  notes?: string
}): Promise<string> {
  const result = await createSupplierWithPinResult(input)

  if (!result.ok) {
    if (result.code === 'PIN_REQUIRED') {
      throw new Error('STORE_PIN_REQUIRED')
    }

    throw new Error(result.message)
  }

  return result.id
}

export async function updateSupplier(input: {
  id: string
  name: string
  phone?: string
  address?: string
  notes?: string
}) {
  await callRpc<void>(
    'dokkan_update_supplier',
    {
      p_supplier_id: input.id,
      p_name: input.name,
      p_phone: input.phone ?? null,
      p_address: input.address ?? null,
      p_notes: input.notes ?? null,
    },
    'update-supplier',
    'inventory'
  )

  revalidatePath('/suppliers')
}

export async function archiveSupplier(id: string) {
  await callRpc<void>(
    'dokkan_archive_supplier',
    {
      p_supplier_id: id,
    },
    'archive-supplier',
    'inventory'
  )

  revalidatePath('/suppliers')
}

export async function saveStoreSettings(input: {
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
}) {
  const storeId = await assertStoreMembership(
    input.storeId,
    'save-store-settings'
  )

  await callRpc<void>(
    'dokkan_upsert_store_settings',
    {
      p_store_id: storeId,
      p_address: input.address ?? null,
      p_logo_url: input.logoUrl ?? null,
      p_invoice_prefix: input.invoicePrefix,
      p_next_invoice_number: input.nextInvoiceNumber,
      p_print_format: input.printFormat,
      p_paper_size: input.paperSize,
      p_rtl: input.rtl,
      p_currency: input.currency,
      p_tax_enabled: input.taxEnabled,
      p_tax_rate: input.taxRate ?? null,
    }
  )

  revalidatePath('/settings')
}
