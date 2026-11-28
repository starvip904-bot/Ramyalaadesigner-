import { redirect } from 'next/navigation'
import SubscriptionRequestManager from '@/app/subscription/subscription-request-manager'
import SubscriptionUpgradeManager from '@/app/subscription/subscription-upgrade-manager'
import {
  PlanGrid,
  SubscriptionHero,
} from '@/components/subscription-plans'
import { getPublicSubscriptionPlanCatalogAction } from '@/app/actions/platform-plan-settings'
import { requireSubscriptionStoreContext } from '@/lib/tenant-context'

export const metadata = {
  title: 'اشتراكي | DOKKAN',
  description: 'إدارة خطة اشتراك متجرك وأسعار الخطط وطلبات الاشتراك.',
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
      name,
      status,
      plan_code,
      subscription_status,
      subscription_started_at,
      subscription_ends_at
    `)
    .eq('id', context.storeId)
    .single()

  if (error || !store) {
    throw new Error('تعذر تحميل بيانات اشتراك المتجر')
  }

  const catalog = await getPublicSubscriptionPlanCatalogAction()

  const planCode = store.plan_code?.toLowerCase() ?? ''

  const planDefinitions = catalog.plans as Record<
    string,
    { name?: string } | undefined
  >

  const planName =
    planDefinitions[planCode]?.name ??
    (planCode ? 'خطة تحتاج إلى مراجعة' : 'لم يتم اختيار خطة بعد')

  const isPendingPayment =
    store.status === 'inactive' &&
    store.subscription_status === 'pending_payment'

  const statusLabels: Record<string, string> = {
    active: 'نشطة',
    inactive: 'غير نشطة',
    grace_period: 'مهلة انتقالية',
    pending_payment: 'بانتظار إثبات الدفع',
    pending: 'قيد الانتظار',
    cancelled: 'ملغاة',
    expired: 'منتهية',
    paused: 'متوقفة مؤقتًا',
  }

  const status =
    statusLabels[store.subscription_status ?? ''] ??
    'غير محددة'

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
            تابع اشتراك متجرك، واختر الخطة المناسبة، وقدم طلب الاشتراك
            وأرفق إثبات الدفع لمراجعته من إدارة Dokkan.
          </p>
        </header>

        <SubscriptionHero
          eyebrow="DOKKAN SUBSCRIPTIONS"
          title={
            isPendingPayment
              ? 'أكمل اشتراك متجرك'
              : 'اختر الخطة المناسبة لنمو متجرك'
          }
          description={
            isPendingPayment
              ? 'متجرك تم إنشاؤه بنجاح. اختر إحدى الخطط المدفوعة، ثم أرسل إثبات الدفع. سيتم تفعيل المتجر بعد مراجعة الطلب والموافقة عليه من الإدارة.'
              : 'اختر إحدى الخطط المدفوعة للحصول على الإمكانيات والحدود المناسبة لنشاطك. جميع طلبات الاشتراك تخضع لمراجعة الإدارة قبل التفعيل.'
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

            <span
              className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                isPendingPayment
                  ? 'bg-amber-50 text-amber-700'
                  : store.subscription_status === 'active'
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-slate-100 text-slate-700'
              }`}
            >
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
                {formatDate(store.subscription_ends_at)}
              </p>
            </div>
          </div>

          {isPendingPayment && (
            <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold leading-7 text-amber-900">
              متجرك في انتظار استكمال الاشتراك. لن تتمكن من استخدام
              لوحة التشغيل أو نقطة البيع قبل رفع إثبات الدفع واعتماد
              الطلب من إدارة Dokkan.
            </p>
          )}
        </section>

        {!isPendingPayment &&
          planCode === 'basic' &&
          store.subscription_status === 'active' && (
            <SubscriptionUpgradeManager
              currentPlanCode={planCode}
              catalog={catalog}
            />
          )}

        <section id="available-plans" className="flex flex-col gap-5">
          <div>
            <h2 className="text-2xl font-extrabold text-slate-950">
              الخطط والأسعار
            </h2>

            <p className="mt-2 text-sm leading-7 text-slate-500">
              قارن بين الخطط المدفوعة واختر الاشتراك الشهري أو السنوي،
              وشاهد الحدود والمميزات والإضافات المتاحة.
            </p>
          </div>

          <PlanGrid
            currentPlan={planCode}
            catalog={catalog}
          />
        </section>

        <section className="rounded-2xl border border-blue-100 bg-blue-50 p-5">
          <h2 className="font-extrabold text-blue-950">
            كيف يتم تفعيل الاشتراك؟
          </h2>

          <ol className="mt-3 flex flex-col gap-2 text-sm leading-7 text-blue-900">
            <li>1. اختر الخطة ودورة الاشتراك المناسبة.</li>
            <li>2. قدم طلب الاشتراك وأرفق إثبات الدفع.</li>
            <li>3. تراجع إدارة Dokkan الطلب وإثبات الدفع.</li>
            <li>4. بعد الموافقة يتم تفعيل الاشتراك وتسجيل العملية.</li>
          </ol>

          <p className="mt-3 text-xs leading-6 text-blue-800">
            إرسال الطلب لا يعني تفعيل الاشتراك تلقائيًا.
            يتم التفعيل فقط بعد اعتماد الطلب من إدارة المنصة.
          </p>
        </section>

        <section>
          <div className="mb-5">
            <h2 className="text-2xl font-extrabold">
              طلبات الاشتراك
            </h2>

            <p className="mt-2 text-sm leading-7 text-slate-500">
              قدم طلب اشتراك جديد، وارفع إثبات الدفع،
              وتابع حالة الطلبات السابقة.
            </p>
          </div>

          <SubscriptionRequestManager
            storeName={store.name}
            catalog={catalog}
          />
        </section>

      </div>
    </main>
  )
}