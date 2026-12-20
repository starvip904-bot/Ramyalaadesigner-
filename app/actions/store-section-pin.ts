
'use server'

import {
  verifyStoreSectionPin,
  setStoreSectionPin,
  verifyStorePin,
  setStorePin,
} from '@/lib/store-section-pin'

import type { StorePinType } from '@/lib/store-section-pin'

type PinActionResult = {
  success: boolean
  message?: string
}

function isValidPinType(value: string): value is StorePinType {
  return value === 'owner' || value === 'inventory'
}

/**
 * التحقق من PIN القديم مؤقتًا أثناء نقل جميع أجزاء التطبيق.
 */
export async function verifyStoreSectionPinAction(
  pin: string
): Promise<PinActionResult> {
  try {
    const success = await verifyStoreSectionPin(pin)

    if (!success) {
      return {
        success: false,
        message: 'رمز PIN غير صحيح أو غير صالح.',
      }
    }

    return { success: true }
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'STORE_SECTION_PIN_VERIFICATION_FAILED'
    ) {
      return {
        success: false,
        message: 'تعذر التحقق من الرمز حاليًا. حاول مرة أخرى.',
      }
    }

    return {
      success: false,
      message: 'حدث خطأ أثناء التحقق من الرمز.',
    }
  }
}

/**
 * حفظ PIN القديم مؤقتًا أثناء الانتقال للنظام الجديد.
 */
export async function setStoreSectionPinAction(
  pin: string
): Promise<{ success: boolean; message: string }> {
  try {
    const success = await setStoreSectionPin(pin)

    if (!success) {
      return {
        success: false,
        message: 'تعذر حفظ رمز PIN.',
      }
    }

    return {
      success: true,
      message: 'تم حفظ رمز PIN بنجاح. ستحتاج إلى إدخاله مرة أخرى.',
    }
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'STORE_SECTION_PIN_INVALID'
    ) {
      return {
        success: false,
        message: 'يجب أن يتكون PIN من 4 إلى 8 أرقام.',
      }
    }

    if (
      error instanceof Error &&
      error.message === 'STORE_ROLE_DENIED'
    ) {
      return {
        success: false,
        message: 'تغيير PIN متاح لمالك المتجر فقط.',
      }
    }

    return {
      success: false,
      message: 'حدث خطأ أثناء حفظ PIN. حاول مرة أخرى.',
    }
  }
}

/**
 * التحقق من PIN المالك أو PIN المخزون.
 */
export async function verifyStorePinAction(
  pin: string,
  pinType: StorePinType
): Promise<PinActionResult> {
  if (!isValidPinType(pinType)) {
    return {
      success: false,
      message: 'نوع رمز الحماية غير صحيح.',
    }
  }

  try {
    const success = await verifyStorePin(pin, pinType)

    if (!success) {
      return {
        success: false,
        message: 'رمز PIN غير صحيح. تحقق من الرمز وحاول مرة أخرى.',
      }
    }

    return {
      success: true,
      message: 'تم التحقق من رمز الحماية بنجاح.',
    }
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'STORE_PIN_VERIFICATION_FAILED'
    ) {
      return {
        success: false,
        message: 'تعذر التحقق من الرمز حاليًا. حاول مرة أخرى.',
      }
    }

    return {
      success: false,
      message: 'حدث خطأ أثناء التحقق من رمز الحماية.',
    }
  }
}

/**
 * تغيير PIN المالك أو PIN المخزون.
 * لا يسمح النظام إلا لمالك المتجر بتنفيذ العملية.
 */
export async function setStorePinAction(
  pin: string,
  pinType: StorePinType
): Promise<{ success: boolean; message: string }> {
  if (!isValidPinType(pinType)) {
    return {
      success: false,
      message: 'نوع رمز الحماية غير صحيح.',
    }
  }

  try {
    const success = await setStorePin(pin, pinType)

    if (!success) {
      return {
        success: false,
        message: 'تعذر حفظ رمز الحماية.',
      }
    }

    return {
      success: true,
      message:
        pinType === 'owner'
          ? 'تم تغيير PIN المالك بنجاح. ستحتاج إلى إدخاله مرة أخرى.'
          : 'تم تغيير PIN المخزون بنجاح. ستحتاج إلى إدخاله مرة أخرى.',
    }
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'STORE_PIN_INVALID'
    ) {
      return {
        success: false,
        message: 'يجب أن يتكون PIN من 4 إلى 8 أرقام.',
      }
    }

    if (
      error instanceof Error &&
      error.message === 'STORE_ROLE_DENIED'
    ) {
      return {
        success: false,
        message: 'تغيير رموز الحماية متاح لمالك المتجر فقط.',
      }
    }

    if (
      error instanceof Error &&
      error.message === 'STORE_PIN_SAVE_FAILED'
    ) {
      return {
        success: false,
        message: 'تعذر حفظ رمز الحماية في قاعدة البيانات.',
      }
    }

    return {
      success: false,
      message: 'حدث خطأ أثناء حفظ رمز الحماية. حاول مرة أخرى.',
    }
  }
}
