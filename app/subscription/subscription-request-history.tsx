
import type { getMySubscriptionRequestsAction } from '@/app/actions/subscription-requests'

type SubscriptionRequest = Awaited<
  ReturnType<typeof getMySubscriptionRequestsAction>
>[number]

const STATUS_LABELS: Record<string, string> = {
  draft: 'مسودة غير مكتملة',
  pending: 'قيد مراجعة الإدارة',
  approved: 'تمت الموافقة',
  rejected: 'مرفوض',
  cancelled: 'ملغي',
}

const REQUEST_TYPE_LABELS: Record<string, string> = {
  subscription: 'اشتراك جديد',
  upgrade: 'ترقية خطة',
}

const PLAN_LABELS: Record<string, string> = {
  free: 'Free',
  basic: 'Basic',
  professional: 'Professional',
  enterprise: 'Enterprise',
}

function formatDate(value: string | null) {
  if (!value) return 'غير محدد'

  return new Date(value).toLocaleString('ar-EG', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Cairo',
  })
}

function formatAmount(value: number | string | null) {
  if (value === null || value === undefined || value === '') {
    return 'غير محدد'
  }

  const amount = Number(value)

  if (!Number.isFinite(amount)) return 'غير محدد'

  return `${amount.toLocaleString('ar-EG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} جنيه`
}

export default function SubscriptionRequestHistory({
  requests,
}: {
  requests: SubscriptionRequest[]
}) {
  return (
    <section
      className="rounded-[1.5rem] border border-slate-200 bg-white p-5 shadow-sm md:p-7"
      dir="rtl"
    >
      <div>
        <h2 className="text-xl font-extrabold text-slate-950">
          سجل طلبات الاشتراك والترقية
        </h2>

        <p className="mt-2 text-sm leading-7 text-slate-500">
          جميع الطلبات السابقة والحالية الخاصة بمتجرك، بما في ذلك
          الطلبات المعتمدة والمرفوضة والمسودات.
        </p>
      </div>

      {requests.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500">
          لا توجد طلبات اشتراك أو ترقية مسجلة حتى الآن.
        </p>
      ) : (
        <div className="mt-5 flex flex-col gap-4">
          {requests.map((request) => {
            const isUpgrade = request.request_type === 'upgrade'
            const planName =
              PLAN_LABELS[request.requested_plan_code] ??
              request.requested_plan_code

            return (
              <article
                key={request.id}
                className="rounded-2xl border border-slate-200 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-extrabold text-slate-950">
                      {isUpgrade ? 'ترقية إلى' : 'اشتراك في'} {planName}
                    </p>

                    <p className="mt-1 text-xs text-slate-500">
                      {REQUEST_TYPE_LABELS[request.request_type] ??
                        request.request_type}
                      {' · '}
                      {formatDate(request.created_at)}
                    </p>

                    <p className="mt-2 break-all text-xs text-slate-400">
                      رقم الطلب: {request.id}
                    </p>
                  </div>

                  <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700">
                    {STATUS_LABELS[request.status] ?? request.status}
                  </span>
                </div>

                <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                  <p className="text-slate-600">
                    المبلغ المعلن:{' '}
                    <strong className="text-slate-900">
                      {formatAmount(request.claimed_amount_egp)}
                    </strong>
                  </p>

                  {isUpgrade && (
                    <>
                      <p className="text-slate-600">
                        رصيد الترقية:{' '}
                        <strong className="text-slate-900">
                          {formatAmount(request.upgrade_credit_egp)}
                        </strong>
                      </p>

                      <p className="text-slate-600">
                        المبلغ المطلوب:{' '}
                        <strong className="text-slate-900">
                          {formatAmount(request.amount_due_egp)}
                        </strong>
                      </p>
                    </>
                  )}

                  {request.verified_amount_egp !== null && (
                    <p className="text-slate-600">
                      المبلغ المعتمد:{' '}
                      <strong className="text-slate-900">
                        {formatAmount(request.verified_amount_egp)}
                      </strong>
                    </p>
                  )}

                  <p className="text-slate-600">
                    آخر تحديث للمراجعة:{' '}
                    <strong className="text-slate-900">
                      {formatDate(request.reviewed_at)}
                    </strong>
                  </p>

                  {request.subscription_ends_at && (
                    <p className="text-slate-600">
                      انتهاء الاشتراك:{' '}
                      <strong className="text-slate-900">
                        {formatDate(request.subscription_ends_at)}
                      </strong>
                    </p>
                  )}
                </div>

                {request.rejection_reason && (
                  <div className="mt-4 rounded-xl bg-red-50 p-3 text-sm leading-6 text-red-700">
                    <strong>سبب الرفض:</strong>{' '}
                    {request.rejection_reason}
                  </div>
                )}

                {request.status === 'pending' && (
                  <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm leading-6 text-amber-800">
                    طلبك قيد مراجعة مالك المنصة. لن تتغير خطتك الحالية
                    إلا بعد اعتماد الطلب.
                  </p>
                )}

                {request.status === 'draft' && (
                  <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm leading-6 text-slate-600">
                    توجد مسودة غير مكتملة. يمكنك استكمالها من واجهة
                    الترقية أعلى هذه الصفحة إذا كانت ما زالت مؤهلة.
                  </p>
                )}
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
