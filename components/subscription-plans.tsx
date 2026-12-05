
import Link from "next/link";
import { Check, ChevronLeft, Crown, Sparkles } from "lucide-react";

export type LandingPlan = {
  code: string;
  name: string;
  billing: string;
  monthlyPriceEgp: number | null;
  limits: {
    stores: number | string;
    branches: number | string;
    users: number | string;
    products: number | string;
    storageGb: number | string;
  };
  features: string[];
};

export type LandingAddon = {
  code: string;
  name: string;
  priceEgp: number;
  billing: string;
};

export type LandingCatalog = {
  currency: string;
  currencyLabel: string;
  billingCycles: {
    monthly: string;
  };
  plans: Record<string, LandingPlan>;
  addons: Record<string, LandingAddon>;
};

const planOrder = ["free", "basic", "professional", "enterprise"];

const descriptions: Record<string, string> = {
  free: "ابدأ إدارة تجارتك دون رسوم اشتراك، مع الحدود الأساسية.",
  basic: "للمتاجر التي تحتاج إلى تنظيم المبيعات والمخزون والفروع.",
  professional: "للأنشطة التجارية المتنامية التي تحتاج إلى إمكانيات أوسع.",
  enterprise: "حلول مرنة للأنشطة والمؤسسات ذات الاحتياجات الخاصة.",
};

const planNames: Record<string, string> = {
  free: "المجانية",
  basic: "الأساسية",
  professional: "الاحترافية",
  enterprise: "المؤسسات",
};

function formatLimit(value: number | string | undefined, unit: string) {
  if (value === undefined || value === null) return "غير محدد";
  if (value === "unlimited") return "غير محدود";
  if (value === "custom") return "حسب الاتفاق";
  if (value === "pending") return "قريبًا";
  return `${value} ${unit}`;
}

function formatPrice(plan: LandingPlan, currencyLabel: string) {
  if (plan.billing === "custom") return "حسب الاتفاق";
  if (plan.billing === "lifetime" || plan.monthlyPriceEgp === 0) {
    return "مجانًا";
  }
  if (plan.monthlyPriceEgp === null) return "تواصل معنا";

  return `${plan.monthlyPriceEgp.toLocaleString("en-US")} ${currencyLabel}`;
}

function getBillingLabel(plan: LandingPlan, monthlyLabel: string) {
  if (plan.billing === "lifetime") return "مدى الحياة";
  if (plan.billing === "monthly") return `${monthlyLabel}ًا`;
  if (plan.billing === "custom") return "حسب الاتفاق";
  return "";
}

export function PlanGrid({
  catalog,
  currentPlan,
}: {
  catalog: LandingCatalog;
  currentPlan?: string;
}) {
  const visiblePlans = planOrder
    .map((code) => catalog.plans?.[code])
    .filter((plan): plan is LandingPlan => Boolean(plan));

  return (
    <div className="grid items-stretch gap-5 sm:grid-cols-2 xl:grid-cols-4">
      {visiblePlans.map((plan) => {
        const isPopular = plan.code === "professional";
        const isCurrent = currentPlan === plan.code;

        const limits = [
          ["المتاجر", formatLimit(plan.limits?.stores, "متجر")],
          ["الفروع", formatLimit(plan.limits?.branches, "فرع")],
          ["المستخدمون", formatLimit(plan.limits?.users, "مستخدم")],
          ["المنتجات النشطة", formatLimit(plan.limits?.products, "منتج")],
          ["التخزين", formatLimit(plan.limits?.storageGb, "GB")],
        ];

        return (
          <article
            key={plan.code}
            className={`relative flex flex-col rounded-3xl border p-6 ${
              isPopular
                ? "border-[#159B9B] bg-[#EAF8F6]/60 shadow-xl shadow-teal-900/10 ring-1 ring-[#159B9B]"
                : "border-slate-200 bg-white shadow-sm"
            }`}
          >
            {isPopular && (
              <span className="absolute -top-3 right-6 inline-flex items-center gap-1 rounded-full bg-[#159B9B] px-4 py-1 text-xs font-extrabold text-white">
                <Sparkles size={13} />
                الأكثر اختيارًا
              </span>
            )}

            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-slate-500">
                  خطة {planNames[plan.code] || plan.name}
                </p>
                <h3 className="mt-3 text-3xl font-extrabold text-[#142B45]">
                  {formatPrice(plan, catalog.currencyLabel || "جنيه")}
                </h3>
                <p className="mt-2 text-xs font-semibold text-slate-500">
                  {getBillingLabel(
                    plan,
                    catalog.billingCycles?.monthly || "شهري",
                  )}
                </p>
              </div>

              {isCurrent && (
                <span className="rounded-full bg-teal-50 px-2.5 py-1 text-[11px] font-bold text-[#117F82]">
                  خطتك الحالية
                </span>
              )}
            </div>

            <p className="mt-5 min-h-14 text-sm leading-7 text-slate-500">
              {descriptions[plan.code] || "خطة لإدارة نشاطك التجاري."}
            </p>

            <Link
              href={plan.code === "enterprise" ? "/sign-up" : `/sign-up?plan=${plan.code}`}
              className={`mt-5 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-extrabold transition ${
                isPopular
                  ? "bg-[#159B9B] text-white hover:bg-[#117F82]"
                  : "border border-slate-200 bg-white text-[#142B45] hover:border-teal-300 hover:bg-teal-50"
              }`}
            >
              {isCurrent
                ? "خطتك الحالية"
                : plan.code === "enterprise"
                  ? "تواصل لطلب الباقة"
                  : plan.code === "free"
                    ? "ابدأ مجانًا"
                    : "اختر الباقة"}
              <ChevronLeft size={17} />
            </Link>

            <div className="my-6 border-t border-slate-200" />

            <p className="mb-4 text-sm font-extrabold text-[#142B45]">
              حدود الباقة
            </p>

            <ul className="space-y-3">
              {limits.map(([label, value]) => (
                <li
                  key={label}
                  className="flex items-start justify-between gap-2 text-sm text-slate-600"
                >
                  <span>{label}</span>
                  <strong className="text-left text-[#142B45]">
                    {value}
                  </strong>
                </li>
              ))}
            </ul>

            <div className="my-5 border-t border-slate-100" />

            <p className="mb-4 text-sm font-extrabold text-[#142B45]">
              مميزات الباقة
            </p>

            {plan.features?.length ? (
              <ul className="flex flex-1 flex-col gap-3">
                {plan.features.map((feature, index) => (
                  <li
                    key={`${plan.code}-${index}`}
                    className="flex items-start gap-2 text-sm leading-6 text-slate-600"
                  >
                    <Check
                      size={17}
                      className="mt-1 shrink-0 text-[#159B9B]"
                    />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">
                تفاصيل المميزات متاحة عند اختيار الباقة.
              </p>
            )}

            {plan.billing === "lifetime" && (
              <p className="mt-5 rounded-xl bg-teal-50 p-3 text-xs leading-6 text-[#117F82]">
                الباقة المجانية مستمرة مدى الحياة، وتُطبق عليها حدود الاستخدام الموضحة.
              </p>
            )}
          </article>
        );
      })}
    </div>
  );
}

export function UsageCard({
  label,
  used,
  limit,
  tone = "teal",
}: {
  label: string;
  used: number;
  limit: string;
  tone?: "teal" | "purple" | "green";
}) {
  const unlimited = limit === "غير محدود";
  const numericLimit = Number(limit);
  const percentage = unlimited
    ? 18
    : Number.isFinite(numericLimit) && numericLimit > 0
      ? Math.min(Math.round((used / numericLimit) * 100), 100)
      : 0;

  const colors = {
    teal: "bg-[#159B9B]",
    purple: "bg-violet-600",
    green: "bg-emerald-500",
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-bold text-slate-700">{label}</p>
        <p className="text-xs text-slate-500">
          {used} / {limit}
        </p>
      </div>
      <div className="mt-4 h-2 rounded-full bg-slate-100">
        <div
          className={`h-2 rounded-full ${colors[tone]}`}
          style={{ width: `${percentage}%` }}
        />
      </div>
      <p className="mt-3 text-xs text-slate-500">
        {unlimited ? "استخدام مرن ضمن خطتك" : `${percentage}% من الحد المتاح`}
      </p>
    </div>
  );
}

export function SubscriptionHero({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <div className="relative overflow-hidden rounded-[1.75rem] bg-gradient-to-l from-[#142B45] to-[#117F82] px-6 py-8 text-white shadow-xl md:px-10 md:py-11">
      <div className="absolute -left-16 -top-20 size-64 rounded-full bg-[#39C6B5]/20 blur-3xl" />
      <div className="absolute -bottom-28 right-10 size-72 rounded-full bg-teal-300/20 blur-3xl" />

      <div className="relative max-w-3xl">
        <div className="flex items-center gap-2 text-sm font-bold text-teal-100">
          <Crown size={17} />
          {eyebrow}
        </div>
        <h1 className="mt-4 text-3xl font-extrabold tracking-tight md:text-4xl">
          {title}
        </h1>
        <p className="mt-4 max-w-2xl text-sm leading-7 text-teal-50 md:text-base">
          {description}
        </p>
      </div>
    </div>
  );
}
