
'use server'

import { revalidatePath } from 'next/cache'
import { requirePlatformOwner } from '@/lib/tenant-context'
import { createClient } from '@/lib/supabase/server'

type JsonObject = Record<string, unknown>

const PLAN_CODES = [
  'basic',
  'professional',
  'enterprise',
] as const

const ADDON_CODES = [
  'extra_branch',
  'extra_user',
  'extra_storage_10gb',
] as const

const LIMIT_CODES = [
  'stores',
  'branches',
  'users',
  'products',
  'storageGb',
] as const

function isObject(value: unknown): value is JsonObject {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value)
  )
}

function isNonEmptyString(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0
  )
}

function isValidPrice(value: unknown, allowNull = false) {
  if (allowNull && value === null) {
    return true
  }

  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0
  )
}

function removeFreePlan(settings: JsonObject): JsonObject {
  const plans = isObject(settings.plans)
    ? { ...settings.plans }
    : {}

  delete plans.free

  return {
    ...settings,
    plans,
  }
}

function validateSettings(settings: unknown): string | null {
  if (!isObject(settings)) {
    return 'بيانات إعدادات الخطط غير صحيحة.'
  }

  if (!isObject(settings.plans)) {
    return 'تعريفات الخطط غير موجودة.'
  }

  if (!isObject(settings.addons)) {
    return 'تعريفات الإضافات غير موجودة.'
  }

  for (const code of PLAN_CODES) {
    const plan = settings.plans[code]

    if (!isObject(plan)) {
      return `بيانات خطة ${code} غير مكتملة.`
    }

    if (plan.code !== code) {
      return `رمز خطة ${code} غير صحيح.`
    }

    if (!isNonEmptyString(plan.name)) {
      return `اكتب اسمًا صحيحًا لخطة ${code}.`
    }

    if (!isNonEmptyString(plan.billing)) {
      return `دورة فوترة خطة ${code} غير صحيحة.`
    }

    if (!isObject(plan.limits)) {
      return `حدود خطة ${code} غير موجودة.`
    }

    if (!Array.isArray(plan.features)) {
      return `مميزات خطة ${code} غير صحيحة.`
    }

    if (
      !plan.features.every(
        (feature) =>
          typeof feature === 'string' &&
          feature.trim().length > 0 &&
          feature.length <= 250
      )
    ) {
      return `راجع قائمة مميزات خطة ${code}.`
    }

    for (const limitCode of LIMIT_CODES) {
      const limit = plan.limits[limitCode]

      if (typeof limit === 'number') {
        if (!Number.isFinite(limit) || limit < 0) {
          return `قيمة الحد ${limitCode} في خطة ${code} غير صحيحة.`
        }
      } else if (
        typeof limit === 'string' &&
        ['unlimited', 'custom', 'pending'].includes(limit)
      ) {
        // قيمة نصية مسموح بها.
      } else {
        return `قيمة الحد ${limitCode} في خطة ${code} غير صحيحة.`
      }
    }

    if (
      !isValidPrice(plan.monthlyPriceEgp, true) ||
      !isValidPrice(plan.annualPriceEgp, true)
    ) {
      return `أسعار خطة ${code} غير صحيحة.`
    }

    if (
      code === 'enterprise' &&
      (
        plan.billing !== 'custom' ||
        plan.monthlyPriceEgp !== null ||
        plan.annualPriceEgp !== null
      )
    ) {
      return 'خطة Enterprise تظل حسب الاتفاق دون سعر ثابت.'
    }

    if (
      (code === 'basic' || code === 'professional') &&
      (
        !isValidPrice(plan.monthlyPriceEgp) ||
        plan.annualPriceEgp !== null
      )
    ) {
      return `خطة ${code} تتطلب سعرًا شهريًا معتمدًا، ويجب ترك السعر السنوي غير محدد مؤقتًا.`
    }
  }

  for (const code of ADDON_CODES) {
    const addon = settings.addons[code]

    if (!isObject(addon)) {
      return `بيانات الإضافة ${code} غير موجودة.`
    }

    if (addon.code !== code) {
      return `رمز الإضافة ${code} غير صحيح.`
    }

    if (!isNonEmptyString(addon.name)) {
      return `اسم الإضافة ${code} غير صحيح.`
    }

    if (!isValidPrice(addon.priceEgp)) {
      return `سعر الإضافة ${code} غير صحيح.`
    }
  }

  if (
    settings.annualDiscountPercent !== undefined &&
    settings.annualDiscountPercent !== null
  ) {
    return 'الخصم السنوي متوقف مؤقتًا ولا يجب تحديد نسبة له.'
  }

  return null
}

export async function getPlatformPlanSettingsAction() {
  const { supabase } = await requirePlatformOwner()

  const { data, error } = await supabase.rpc(
    'dokkan_get_platform_plan_settings'
  )

  if (error) {
    console.error('[platform-plan-settings-read]', {
      code: error.code,
    })

    throw new Error(
      'تعذر تحميل إعدادات الخطط من قاعدة البيانات.'
    )
  }

  if (!isObject(data) || !isObject(data.settings)) {
    throw new Error(
      'بيانات إعدادات الخطط غير موجودة أو غير مكتملة.'
    )
  }

  const settings = removeFreePlan(data.settings)
  const validationError = validateSettings(settings)

  if (validationError) {
    throw new Error(validationError)
  }

  return {
    settings,
    version:
      typeof data.version === 'number'
        ? data.version
        : null,
    updatedAt:
      typeof data.updatedAt === 'string'
        ? data.updatedAt
        : null,
  }
}

export async function getPublicSubscriptionPlanCatalogAction() {
  const supabase = await createClient()

  const { data, error } = await supabase.rpc(
    'dokkan_get_public_subscription_plan_catalog'
  )

  if (error) {
    console.error('[public-subscription-plan-catalog]', {
      code: error.code,
    })

    throw new Error(
      'تعذر تحميل الخطط والأسعار الحالية.'
    )
  }

  if (
    !isObject(data) ||
    !isObject(data.plans) ||
    !isObject(data.addons)
  ) {
    throw new Error(
      'بيانات الخطط والأسعار غير مكتملة.'
    )
  }

  const plans: JsonObject = {}

  for (const code of PLAN_CODES) {
    const rawPlan = data.plans[code]

    if (!isObject(rawPlan)) {
      continue
    }

    plans[code] = {
      ...rawPlan,
      annualPriceEgp: null,
    }
  }

  const rawCycles = isObject(data.billingCycles)
    ? data.billingCycles
    : {}

  const billingCycles: Record<string, string> = {}

  if (typeof rawCycles.monthly === 'string') {
    billingCycles.monthly = rawCycles.monthly
  }

  return {
    currency:
      typeof data.currency === 'string'
        ? data.currency
        : 'EGP',

    currencyLabel:
      typeof data.currencyLabel === 'string'
        ? data.currencyLabel
        : 'جنيه',

    billingCycles,

    annualDiscountPercent: null,

    plans,
    addons: data.addons,
  }
}

export async function updatePlatformPlanSettingsAction(input: {
  settings: unknown
  reason: string
}) {
  const { supabase } = await requirePlatformOwner()

  if (!isObject(input?.settings)) {
    throw new Error('بيانات إعدادات الخطط غير صحيحة.')
  }

  if (!isObject(input.settings.plans)) {
    throw new Error('تعريفات الخطط غير موجودة.')
  }

  const { data: currentData, error: currentError } =
    await supabase.rpc(
      'dokkan_get_platform_plan_settings'
    )

  if (currentError) {
    console.error('[platform-plan-settings-current-read]', {
      code: currentError.code,
    })

    throw new Error(
      'تعذر قراءة إعدادات الخطط الحالية قبل الحفظ.'
    )
  }

  if (
    !isObject(currentData) ||
    !isObject(currentData.settings) ||
    !isObject(currentData.settings.plans) ||
    !isObject(currentData.settings.plans.free)
  ) {
    throw new Error(
      'تعريف الخطة القديمة غير موجود. لم يتم إجراء أي تعديل.'
    )
  }

  const currentPlans = currentData.settings.plans

  const settings: JsonObject = {
    ...input.settings,
    annualDiscountPercent: null,
    billingCycles: {
      monthly: 'شهري',
    },
    plans: {
      ...input.settings.plans,
      free: currentPlans.free,
    },
  }

  const plans = settings.plans as JsonObject

  for (const code of ['basic', 'professional'] as const) {
    const plan = plans[code]

    if (isObject(plan)) {
      plans[code] = {
        ...plan,
        annualPriceEgp: null,
      }
    }
  }

  const validationError = validateSettings(settings)

  if (validationError) {
    throw new Error(validationError)
  }

  const reason = input.reason?.trim() || null

  if (reason && reason.length > 500) {
    throw new Error('سبب التعديل يجب ألا يتجاوز 500 حرف.')
  }

  const { data, error } = await supabase.rpc(
    'dokkan_update_platform_plan_settings',
    {
      p_settings: settings as never,
      p_reason: reason,
    }
  )

  if (error) {
    console.error('[platform-plan-settings-update]', {
      code: error.code,
    })

    if (
      error.message?.toLowerCase().includes('not authorized')
    ) {
      throw new Error(
        'ليس لديك صلاحية تعديل إعدادات المنصة.'
      )
    }

    throw new Error(
      'تعذر حفظ إعدادات الخطط. راجع البيانات وحاول مرة أخرى.'
    )
  }

  const result = data as {
    success?: boolean
    version?: number
    updatedAt?: string
  } | null

  if (!result?.success) {
    throw new Error(
      'لم يتم تأكيد حفظ إعدادات الخطط.'
    )
  }

  revalidatePath('/platform')
  revalidatePath('/subscription')

  return {
    ok: true as const,
    version: result.version ?? null,
    updatedAt: result.updatedAt ?? null,
    message: 'تم حفظ إعدادات الخطط وتسجيل العملية الإدارية.',
  }
}
