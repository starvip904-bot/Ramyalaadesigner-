
import { redirect } from 'next/navigation'

import SubscriptionRequestManager from './subscription-request-manager'
import SubscriptionUpgradeManager from './subscription-upgrade-manager'
import SubscriptionRequestHistory from './subscription-request-history'

import { SubscriptionHero } from '@/components/subscription-plans'
import { getPublicSubscriptionPlanCatalogAction } from '@/app/actions/platform-plan-settings'
import { getMySubscriptionRequestsAction } from '@/app/actions/subscription-requests'
import { requireSubscriptionStoreContext } from '@/lib/tenant-context'

export const metadata = {
  title: 'اشتراكي | DOKKAN',
  description: 'إدارة خطة اشتراك متجرك وطلبات الاشتراك.',
}

const planNames: Record<string, string> = {
  free: 'Free المجانية الدائمة',
  basic: 'Basic',
  professional: 'Professional',
  enterprise: 'Enterprise',
}

function formatDate(value: string | null) {
  if (!value) return 'غير محدد'

  return new Date(value).toLocaleDateString('ar-EG', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Africa/Cairo',
  })
}

export default async function SubscriptionPage() {
  const context = await requireSubscriptionStoreContext().catch(
    () => null
  )

  if (!context) {
    redirect('/login')
  }

  const { data: store, error } = await context.supabase
    .from('dokkan_stores')
    .select(`
      plan_code,
      subscription_status,
      subscription_started_at,
      subscription_ends_at
    `)
    .eq('id', context.storeId)
    .single()

  if (error || !store) {
    throw new Error('تعذر تحميل بيانات اشتراك المتجر.')
  }

  const planCode = store.plan_code?.toLowerCase() ?? 'free'
  const planName = planNames[planCode] ?? 'خطة غير محددة'

  const statusLabels: Record<string, string> = {
    active: 'نشطة',
    inactive: 'غير نشطة',
    cancelled: 'ملغاة',
    expired: 'منتهية',
    pending: 'قيد الانتظار',
    pending_payment: 'في انتظار الدفع',
  }

  const status =
    statusLabels[store.subscription_status ?? ''] ??
    'غير محددة'

  const isPermanentFree =
    planCode === 'free' &&
    store.subscription_status === 'active' &&
    !store.subscription_ends_at

  const isOwner = context.membership.role === 'owner'

  const isEligibleForUpgrade =
    isOwner &&
    planCode === 'basic' &&
    store.subscription_status === 'active' &&
    !!store.subscription_ends_at &&
    new Date(store.subscription_ends_at).getTime() > Date.now()

  const catalog = isOwner
    ? await getPublicSubscriptionPlanCatalogAction()
    : null

  const subscriptionRequests =
    isEligibleForUpgrade
      ? await getMySubscriptionRequestsAction()
      : []

  const existingUpgrade = subscriptionRequests.find(
    (request) =>
      request.request_type === 'upgrade' &&
      (request.status === 'draft' ||
        request.status === 'pending')
  )

  const upgradeRequest:
    | Parameters<typeof SubscriptionUpgradeManager>[0]['existingRequest']
    = existingUpgrade
      ? {
          id: existingUpgrade.id,
          status: existingUpgrade.status as 'draft' | 'pending',
          proof_mime_type: existingUpgrade.proof_mime_type,
          billing_cycle: existingUpgrade.billing_cycle,
          current_plan_code: existingUpgrade.current_plan_code,
          target_plan_price_egp: existingUpgrade.target_plan_price_egp,
          upgrade_credit_egp: existingUpgrade.upgrade_credit_egp,
          amount_due_egp: existingUpgrade.amount_due_egp,
        }
      : null

  return (
    <main
      className="min-h-screen bg-[#f7f9fc] px-4 py-6 text-slate-950 md:px-8 md:py-10"
      dir="rtl"
    >
      <div className="mx-auto flex max-w-[1500px] flex-col gap-8">
        <header>
          <p className="text-sm font-extrabold tracking-wide text-blue-700">
            الاشتراك والفوترة
          </p>

          <h1 className="mt-2 text-3xl font-extrabold tracking-tight">
            خطة متجرك
          </h1>

          <p className="mt-2 text-sm text-slate-500">
            إدارة الاشتراك ومتابعة طلبات الدفع الخاصة بمتجرك.
          </p>
        </header>

        <SubscriptionHero
          eyebrow="اشتراك متجرك"
          title={
            isPermanentFree
              ? 'أنت على الخطة المجانية الدائمة'
              : `خطتك الحالية: ${planName}`
          }
          description={
            isPermanentFree
              ? 'تستفيد من خطة Dokkan Free دون رسوم اشتراك ودون تاريخ انتهاء. لن يتم تفعيل أي خطة مدفوعة تلقائيًا.'
              : 'يمكنك متابعة حالة اشتراكك وتقديم طلب الاشتراك أو الترقية وفق الخطة المتاحة.'
          }
        />

        <section className="rounded-[1.5rem] border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-sm text-slate-500">
                الخطة الحالية
              </p>

              <h2 className="mt-2 text-2xl font-extrabold">
                {planName}
              </h2>
            </div>

            <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700">
              {status}
            </span>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl bg-slate-50 p-4">
              <p className="text-xs text-slate-500">
                بداية الاشتراك
              </p>

              <p className="mt-2 font-bold">
                {formatDate(store.subscription_started_at)}
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 p-4">
              <p className="text-xs text-slate-500">
                تاريخ انتهاء الاشتراك
              </p>

              <p className="mt-2 font-bold">
                {isPermanentFree
                  ? 'لا يوجد تاريخ انتهاء'
                  : formatDate(store.subscription_ends_at)}
              </p>
            </div>
          </div>

          {isPermanentFree && (
            <p className="mt-5 rounded-xl bg-emerald-50 p-4 text-sm font-semibold leading-7 text-emerald-800">
              خطتك المجانية دائمة. لا يوجد تجديد شهري أو سنوي،
              ولا يتم تحصيل أي مبالغ منك.
            </p>
          )}

          {context.isPendingPayment && (
            <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold leading-7 text-amber-800">
              متجرك في انتظار استكمال طلب الاشتراك ومراجعة إثبات الدفع.
              يمكنك استكمال الطلب من القسم الموجود أسفل الصفحة.
            </p>
          )}
        </section>

        {isOwner && catalog ? (
          isEligibleForUpgrade ? (
            <>
              <SubscriptionUpgradeManager
                currentPlanCode={planCode}
                catalog={catalog}
                existingRequest={upgradeRequest}
              />

              <SubscriptionRequestHistory
                requests={subscriptionRequests}
              />
            </>
          ) : (
            <SubscriptionRequestManager
              storeName={context.storeName}
              catalog={catalog}
            />
          )
        ) : (
          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-lg font-extrabold">
              طلبات الاشتراك
            </h2>

            <p className="mt-2 text-sm leading-7 text-slate-500">
              تقديم طلبات الاشتراك ورفع إثباتات الدفع متاح لصاحب المتجر فقط.
              يمكنك التواصل مع صاحب المتجر لمتابعة حالة الاشتراك.
            </p>
          </section>
        )}
      </div>
    </main>
  )
}
