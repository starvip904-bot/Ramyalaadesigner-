
import Link from "next/link";
import {
  ArrowLeft,
  BarChart3,
  Boxes,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ClipboardList,
  LayoutDashboard,
  LockKeyhole,
  Package,
  Receipt,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  Store,
  Users,
  Wallet,
  Zap,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";

type PublicPlan = {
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

type PublicAddon = {
  code: string;
  name: string;
  priceEgp: number;
  billing: string;
};

type PublicCatalog = {
  currency: string;
  currencyLabel: string;
  billingCycles: {
    monthly: string;
  };
  plans: Record<string, PublicPlan>;
  addons: Record<string, PublicAddon>;
};

const planPresentation: Record<
  string,
  { description: string; popular: boolean; cta: string }
> = {
  free: {
    description: "ابدأ تنظيم تجارتك بدون تكلفة، مع الأدوات الأساسية لإدارة متجرك.",
    popular: false,
    cta: "ابدأ مجانًا",
  },
  basic: {
    description: "للمتاجر التي تريد تنظيم المبيعات والمخزون وإدارة فروعها.",
    popular: false,
    cta: "اشترك في الأساسية",
  },
  professional: {
    description: "للتجارة المتنامية التي تحتاج إلى إدارة أكثر تقدمًا.",
    popular: true,
    cta: "اختر الاحترافية",
  },
  enterprise: {
    description: "حلول مرنة للأنشطة والمؤسسات ذات الاحتياجات الكبيرة.",
    popular: false,
    cta: "ابدأ طلبك",
  },
};

const planOrder = ["free", "basic", "professional", "enterprise"];

const features = [
  {
    icon: LayoutDashboard,
    title: "لوحة تحكم موحدة",
    description: "تابع مبيعاتك ومخزونك وأداء فروعك من شاشة واحدة.",
  },
  {
    icon: Package,
    title: "إدارة المنتجات والمخزون",
    description: "نظّم منتجاتك وأرصدة المخزون وحركات الإضافة والصرف.",
  },
  {
    icon: ShoppingCart,
    title: "نقطة البيع POS",
    description: "سجّل المبيعات بسرعة وتابع عمليات البيع والفواتير.",
  },
  {
    icon: Building2,
    title: "إدارة الفروع",
    description: "تابع فروعك وحركة البضاعة بينها من مكان واحد.",
  },
  {
    icon: Users,
    title: "إدارة العملاء والموردين",
    description: "احتفظ ببيانات العملاء والموردين وتابع تعاملاتك معهم.",
  },
  {
    icon: BarChart3,
    title: "تقارير وتحليلات",
    description: "افهم أداء تجارتك واتخذ قراراتك بناءً على الأرقام.",
  },
  {
    icon: ShieldCheck,
    title: "صلاحيات المستخدمين",
    description: "حدد لكل موظف الأقسام والعمليات المسموح له باستخدامها.",
  },
  {
    icon: Receipt,
    title: "المشتريات والمصروفات",
    description: "تابع مشترياتك ومصروفاتك وسجلات العمليات.",
  },
];

const faqs = [
  {
    question: "هل أستطيع تجربة Dokkan مجانًا؟",
    answer:
      "نعم، توجد باقة مجانية مدى الحياة بحدود استخدام محددة، ويمكنك البدء بها ثم الترقية عندما تحتاج إلى مميزات إضافية.",
  },
  {
    question: "هل النظام يعمل على الموبايل؟",
    answer:
      "نعم، واجهة Dokkan مصممة لتعمل من المتصفح على الموبايل والتابلت والكمبيوتر.",
  },
  {
    question: "هل أستطيع إدارة أكثر من فرع؟",
    answer:
      "نعم، يمكنك إدارة الفروع ومتابعة المخزون والعمليات حسب حدود الباقة التي تختارها.",
  },
  {
    question: "كيف يتم حساب الاشتراك؟",
    answer:
      "الاشتراكات المدفوعة المعروضة في Dokkan شهرية، ويمكنك مراجعة السعر والحدود الحالية لكل باقة قبل الاشتراك.",
  },
  {
    question: "هل يمكنني تغيير الباقة لاحقًا؟",
    answer:
      "يمكنك الترقية إلى باقة أعلى عندما تحتاج إلى حدود أو مميزات إضافية.",
  },
  {
    question: "هل يمكن إضافة فروع أو مستخدمين أو مساحة تخزين؟",
    answer:
      "تتوفر إضافات اختيارية للفروع والمستخدمين ومساحة التخزين، وتظهر أسعارها الحالية في قسم الباقات.",
  },
  {
    question: "هل بيانات متجري منفصلة عن المتاجر الأخرى؟",
    answer:
      "تم تصميم النظام لإدارة بيانات المتاجر وفق نطاق وصلاحيات كل متجر ومستخدميه.",
  },
];

function formatLimit(value: number | string | undefined, unit: string) {
  if (value === undefined || value === null || value === "custom") {
    return "حسب الاتفاق";
  }

  return `${value} ${unit}`;
}

function formatPrice(
  price: number | null | undefined,
  currencyLabel: string,
  billing: string,
) {
  if (billing === "custom") return "حسب الاتفاق";
  if (billing === "lifetime" || price === 0) return "مجانًا";
  if (price === null || price === undefined) return "تواصل معنا";

  return `${price.toLocaleString("en-US")} ${currencyLabel}`;
}

function getPlanName(code: string, name: string) {
  const names: Record<string, string> = {
    free: "المجانية",
    basic: "الأساسية",
    professional: "الاحترافية",
    enterprise: "المؤسسات",
  };

  return names[code] || name;
}

function getBillingLabel(billing: string, monthlyLabel: string) {
  if (billing === "lifetime") return "مدى الحياة";
  if (billing === "monthly") return `${monthlyLabel}ًا`;
  if (billing === "custom") return "حسب الاتفاق";
  return "راجع تفاصيل الباقة";
}

function getAddonOrder(addons: Record<string, PublicAddon>) {
  const order = ["extra_branch", "extra_user", "extra_storage_10gb"];

  return order
    .map((code) => addons[code])
    .filter((addon): addon is PublicAddon => Boolean(addon));
}

export default async function HomePage() {
  let catalog: PublicCatalog | null = null;

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc(
      "dokkan_get_public_landing_plan_catalog",
    );

    if (!error && data && typeof data === "object" && data.plans) {
      catalog = data as PublicCatalog;
    } else if (error) {
      console.error("Landing plan catalog error:", error.message);
    }
  } catch (error) {
    console.error("Landing page catalog could not be loaded:", error);
  }

  const currencyLabel = catalog?.currencyLabel || "جنيه";
  const monthlyLabel = catalog?.billingCycles?.monthly || "شهري";
  const visiblePlans = catalog
    ? planOrder
        .map((code) => catalog?.plans?.[code])
        .filter((plan): plan is PublicPlan => Boolean(plan))
    : [];

  const addons = catalog ? getAddonOrder(catalog.addons || {}) : [];

  return (
    <main
      dir="rtl"
      className="min-h-screen overflow-hidden bg-white text-slate-800"
    >
      {/* Navigation */}
      <header className="sticky top-0 z-50 border-b border-slate-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6 lg:px-8">
          <Link href="/" className="flex items-center gap-2">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#159B9B] text-white shadow-md shadow-teal-900/10">
              <Store size={23} />
            </span>
            <span className="text-2xl font-extrabold tracking-tight text-[#142B45]">
              DOKKAN
            </span>
          </Link>

          <nav className="hidden items-center gap-7 text-sm font-semibold text-slate-600 lg:flex">
            <a href="#features" className="transition hover:text-[#159B9B]">
              المميزات
            </a>
            <a href="#how" className="transition hover:text-[#159B9B]">
              كيف يعمل
            </a>
            <a href="#pricing" className="transition hover:text-[#159B9B]">
              الباقات والأسعار
            </a>
            <a href="#faq" className="transition hover:text-[#159B9B]">
              الأسئلة الشائعة
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="hidden rounded-xl px-4 py-2.5 text-sm font-bold text-slate-700 transition hover:bg-slate-100 sm:block"
            >
              تسجيل الدخول
            </Link>
            <Link
              href="/sign-up"
              className="rounded-xl bg-[#159B9B] px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-teal-700/20 transition hover:bg-[#117F82]"
            >
              ابدأ مجانًا
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative bg-gradient-to-br from-[#E8F8F6] via-white to-[#F1F5F9]">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-20 sm:px-6 md:py-28 lg:grid-cols-2 lg:px-8">
          <div className="relative z-10">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-teal-100 bg-white px-4 py-2 text-sm font-bold text-[#117F82] shadow-sm">
              <Zap size={16} />
              إدارة تجارتك أصبحت أسهل
            </div>

            <h1 className="text-4xl font-extrabold leading-tight tracking-tight text-[#142B45] sm:text-5xl lg:text-6xl">
              كل تجارتك في مكان واحد مع{" "}
              <span className="text-[#159B9B]">Dokkan</span>
            </h1>

            <p className="mt-6 max-w-xl text-lg leading-9 text-slate-600">
              منصة ذكية لإدارة الأنشطة التجارية والمتاجر والفروع والمبيعات
              والمخزون والعملاء. نظّم شغلك، تابع أداء تجارتك، وخد قراراتك بثقة
              من أي مكان.
            </p>

            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Link
                href="/sign-up"
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#159B9B] px-7 py-4 font-extrabold text-white shadow-xl shadow-teal-700/20 transition hover:-translate-y-1 hover:bg-[#117F82]"
              >
                ابدأ مجانًا الآن
                <ArrowLeft size={19} />
              </Link>
              <a
                href="#features"
                className="inline-flex items-center justify-center rounded-2xl border border-slate-200 bg-white px-7 py-4 font-bold text-[#142B45] transition hover:border-teal-300 hover:text-[#117F82]"
              >
                اكتشف المميزات
              </a>
            </div>

            <div className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-sm font-semibold text-slate-500">
              <span className="flex items-center gap-2">
                <Check size={17} className="text-[#159B9B]" />
                باقة مجانية
              </span>
              <span className="flex items-center gap-2">
                <Check size={17} className="text-[#159B9B]" />
                يعمل على الموبايل
              </span>
              <span className="flex items-center gap-2">
                <Check size={17} className="text-[#159B9B]" />
                إدارة متعددة الفروع
              </span>
            </div>
          </div>

          {/* Illustrative dashboard preview */}
          <div className="relative mx-auto w-full max-w-xl">
            <div className="absolute -inset-5 rounded-[2.5rem] bg-teal-200/40 blur-3xl" />
            <div className="relative rounded-3xl border border-slate-200 bg-white p-4 shadow-2xl shadow-[#142B45]/10 sm:p-6">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <p className="text-xs font-semibold text-slate-400">
                    لوحة التحكم
                  </p>
                  <h3 className="mt-1 text-lg font-extrabold text-[#142B45]">
                    ملخص تجارتك
                  </h3>
                </div>
                <span className="rounded-xl bg-teal-50 p-3 text-[#159B9B]">
                  <LayoutDashboard size={22} />
                </span>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3">
                {[
                  {
                    label: "إجمالي المبيعات",
                    value: "24,850 ج.م",
                    icon: Wallet,
                    color: "text-emerald-600",
                    bg: "bg-emerald-50",
                  },
                  {
                    label: "الطلبات",
                    value: "156",
                    icon: ClipboardList,
                    color: "text-[#159B9B]",
                    bg: "bg-teal-50",
                  },
                  {
                    label: "المنتجات",
                    value: "348",
                    icon: Boxes,
                    color: "text-violet-600",
                    bg: "bg-violet-50",
                  },
                  {
                    label: "العملاء",
                    value: "92",
                    icon: Users,
                    color: "text-amber-600",
                    bg: "bg-amber-50",
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="rounded-2xl border border-slate-100 bg-slate-50/70 p-4"
                  >
                    <span
                      className={`mb-3 inline-flex rounded-xl p-2 ${item.bg} ${item.color}`}
                    >
                      <item.icon size={19} />
                    </span>
                    <p className="text-xs font-semibold text-slate-500">
                      {item.label}
                    </p>
                    <p className="mt-1 text-lg font-extrabold text-[#142B45]">
                      {item.value}
                    </p>
                  </div>
                ))}
              </div>

              <div className="mt-4 rounded-2xl border border-slate-100 p-4">
                <div className="flex items-center justify-between">
                  <p className="font-bold text-[#142B45]">أداء المبيعات</p>
                  <span className="text-xs font-semibold text-[#159B9B]">
                    عرض توضيحي
                  </span>
                </div>
                <div className="mt-5 flex h-28 items-end gap-2">
                  {[38, 55, 43, 70, 58, 85, 65, 95, 72, 100, 78, 90].map(
                    (height, i) => (
                      <div
                        key={i}
                        className="flex-1 rounded-t-md bg-gradient-to-t from-[#117F82] to-[#39C6B5]"
                        style={{ height: `${height}%` }}
                      />
                    ),
                  )}
                </div>
                <div className="mt-2 flex justify-between text-[10px] font-semibold text-slate-400">
                  <span>الأسبوع الأول</span>
                  <span>الأسبوع الثاني</span>
                  <span>الأسبوع الثالث</span>
                </div>
              </div>

              <div className="mt-4 flex items-center gap-3 rounded-2xl bg-teal-50 p-4">
                <span className="rounded-xl bg-white p-2 text-[#159B9B]">
                  <ShieldCheck size={20} />
                </span>
                <div>
                  <p className="text-sm font-extrabold text-[#142B45]">
                    إدارة أكثر تنظيمًا
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    تابع عملياتك من لوحة واحدة
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section
        id="features"
        className="scroll-mt-24 px-4 py-20 sm:px-6 lg:px-8"
      >
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-2xl text-center">
            <span className="text-sm font-extrabold text-[#159B9B]">
              كل ما تحتاجه تجارتك
            </span>
            <h2 className="mt-3 text-3xl font-extrabold text-[#142B45] sm:text-4xl">
              أدوات قوية لإدارة شغلك بسهولة
            </h2>
            <p className="mt-4 leading-8 text-slate-500">
              بدل ما تستخدم أنظمة متفرقة، اجمع عمليات نشاطك التجاري في منصة
              واحدة.
            </p>
          </div>

          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {features.map((feature) => (
              <div
                key={feature.title}
                className="group rounded-2xl border border-slate-200 bg-white p-6 transition hover:-translate-y-1 hover:border-teal-200 hover:shadow-xl hover:shadow-[#142B45]/5"
              >
                <span className="inline-flex rounded-2xl bg-teal-50 p-3 text-[#159B9B] transition group-hover:bg-[#159B9B] group-hover:text-white">
                  <feature.icon size={24} />
                </span>
                <h3 className="mt-5 text-lg font-extrabold text-[#142B45]">
                  {feature.title}
                </h3>
                <p className="mt-2 text-sm leading-7 text-slate-500">
                  {feature.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section
        id="how"
        className="scroll-mt-24 bg-[#F5F7FA] px-4 py-20 sm:px-6 lg:px-8"
      >
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-2xl text-center">
            <span className="text-sm font-extrabold text-[#159B9B]">
              ابدأ في دقائق
            </span>
            <h2 className="mt-3 text-3xl font-extrabold text-[#142B45] sm:text-4xl">
              ثلاث خطوات لتنظيم تجارتك
            </h2>
            <p className="mt-4 leading-8 text-slate-500">
              ابدأ بحسابك، جهّز متجرك، وانطلق في إدارة عملياتك.
            </p>
          </div>

          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {[
              {
                number: "01",
                icon: Users,
                title: "أنشئ حسابك",
                desc: "سجّل بالبريد الإلكتروني وكلمة المرور وأكّد بريدك.",
              },
              {
                number: "02",
                icon: Store,
                title: "أضف بيانات نشاطك",
                desc: "أدخل اسم النشاط التجاري والبيانات الأساسية وابدأ الإعداد.",
              },
              {
                number: "03",
                icon: Smartphone,
                title: "ابدأ الإدارة",
                desc: "تابع منتجاتك ومخزونك وعملياتك من أي جهاز.",
              },
            ].map((step) => (
              <div
                key={step.number}
                className="rounded-3xl border border-slate-200 bg-white p-7 text-center"
              >
                <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-teal-50 text-[#159B9B]">
                  <step.icon size={29} />
                </span>
                <p className="mt-5 text-sm font-extrabold text-[#159B9B]">
                  الخطوة {step.number}
                </p>
                <h3 className="mt-2 text-xl font-extrabold text-[#142B45]">
                  {step.title}
                </h3>
                <p className="mt-3 text-sm leading-7 text-slate-500">
                  {step.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section
        id="pricing"
        className="scroll-mt-24 px-4 py-20 sm:px-6 lg:px-8"
      >
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-2xl text-center">
            <span className="text-sm font-extrabold text-[#159B9B]">
              باقات تناسب احتياجك
            </span>
            <h2 className="mt-3 text-3xl font-extrabold text-[#142B45] sm:text-4xl">
              ابدأ مجانًا وتوسّع وقت ما تحتاج
            </h2>
            <p className="mt-4 leading-8 text-slate-500">
              اختار الباقة المناسبة لحجم تجارتك. الأسعار والحدود تُعرض من
              إعدادات الاشتراك الحالية.
            </p>
            <p className="mt-3 inline-flex rounded-full bg-teal-50 px-4 py-2 text-sm font-bold text-[#117F82]">
              الباقات المدفوعة باشتراك شهري
            </p>
          </div>

          {catalog && visiblePlans.length > 0 ? (
            <div className="mt-12 grid items-stretch gap-5 sm:grid-cols-2 xl:grid-cols-4">
              {visiblePlans.map((plan) => {
                const presentation =
                  planPresentation[plan.code] || planPresentation.basic;
                const isEnterprise = plan.billing === "custom";
                const isFree = plan.billing === "lifetime";

                const limitItems = [
                  {
                    label: "المتاجر",
                    value: formatLimit(plan.limits?.stores, "متجر"),
                  },
                  {
                    label: "الفروع",
                    value: formatLimit(plan.limits?.branches, "فرع"),
                  },
                  {
                    label: "المستخدمون",
                    value: formatLimit(plan.limits?.users, "مستخدم"),
                  },
                  {
                    label: "المنتجات النشطة",
                    value: formatLimit(plan.limits?.products, "منتج"),
                  },
                  {
                    label: "التخزين",
                    value: formatLimit(plan.limits?.storageGb, "GB"),
                  },
                ];

                return (
                  <div
                    key={plan.code}
                    className={`relative flex flex-col rounded-3xl border p-6 ${
                      presentation.popular
                        ? "border-[#159B9B] bg-[#EAF8F6]/60 shadow-xl shadow-teal-900/10 ring-1 ring-[#159B9B]"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    {presentation.popular && (
                      <span className="absolute -top-3 right-6 rounded-full bg-[#159B9B] px-4 py-1 text-xs font-extrabold text-white">
                        الأكثر اختيارًا
                      </span>
                    )}

                    <h3 className="text-xl font-extrabold text-[#142B45]">
                      {getPlanName(plan.code, plan.name)}
                    </h3>

                    <p className="mt-2 min-h-12 text-sm leading-6 text-slate-500">
                      {presentation.description}
                    </p>

                    <div className="mt-5">
                      <p className="text-3xl font-extrabold text-[#142B45]">
                        {formatPrice(
                          plan.monthlyPriceEgp,
                          currencyLabel,
                          plan.billing,
                        )}
                      </p>
                      <p className="mt-1 text-xs font-semibold text-slate-500">
                        {getBillingLabel(plan.billing, monthlyLabel)}
                      </p>
                    </div>

                    <Link
                      href="/sign-up"
                      className={`mt-6 flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-extrabold transition ${
                        presentation.popular
                          ? "bg-[#159B9B] text-white hover:bg-[#117F82]"
                          : "border border-slate-200 bg-white text-[#142B45] hover:border-teal-300 hover:text-[#117F82]"
                      }`}
                    >
                      {isEnterprise ? "تواصل لطلب الباقة" : presentation.cta}
                      <ChevronLeft size={17} />
                    </Link>

                    <div className="my-6 border-t border-slate-200" />

                    <p className="mb-4 text-sm font-extrabold text-[#142B45]">
                      حدود الباقة
                    </p>

                    <ul className="space-y-3">
                      {limitItems.map((item) => (
                        <li
                          key={item.label}
                          className="flex items-start justify-between gap-2 text-sm leading-6 text-slate-600"
                        >
                          <span>{item.label}</span>
                          <strong className="text-left text-[#142B45]">
                            {item.value}
                          </strong>
                        </li>
                      ))}
                    </ul>

                    <div className="my-5 border-t border-slate-100" />

                    <p className="mb-4 text-sm font-extrabold text-[#142B45]">
                      مميزات الباقة
                    </p>

                    {Array.isArray(plan.features) &&
                    plan.features.length > 0 ? (
                      <ul className="space-y-3">
                        {plan.features.map((item) => (
                          <li
                            key={item}
                            className="flex items-start gap-2 text-sm leading-6 text-slate-600"
                          >
                            <Check
                              size={17}
                              className="mt-1 shrink-0 text-[#159B9B]"
                            />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-slate-500">
                        تفاصيل المميزات متاحة عند اختيار الباقة.
                      </p>
                    )}

                    {isFree && (
                      <p className="mt-5 rounded-xl bg-slate-50 p-3 text-xs leading-6 text-slate-500">
                        الباقة المجانية مستمرة مدى الحياة، وتُطبق عليها حدود
                        الاستخدام الموضحة أعلاه.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="mt-12 rounded-3xl border border-slate-200 bg-slate-50 px-6 py-12 text-center">
              <Store className="mx-auto text-[#159B9B]" size={34} />
              <h3 className="mt-4 text-lg font-extrabold text-[#142B45]">
                تعذر تحميل أسعار الباقات حاليًا
              </h3>
              <p className="mt-2 text-sm leading-7 text-slate-500">
                حاول مرة أخرى لاحقًا، أو أنشئ حسابًا مجانيًا للبدء في استخدام
                Dokkan.
              </p>
              <Link
                href="/sign-up"
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#159B9B] px-6 py-3 text-sm font-bold text-white transition hover:bg-[#117F82]"
              >
                إنشاء حساب <ArrowLeft size={17} />
              </Link>
            </div>
          )}

          {catalog && addons.length > 0 && (
            <div className="mt-8 rounded-2xl border border-slate-200 bg-[#F5F7FA] p-5">
              <h3 className="font-extrabold text-[#142B45]">
                إضافات حسب احتياجك
              </h3>
              <p className="mt-2 text-sm text-slate-500">
                يمكنك إضافة موارد إضافية حسب احتياج نشاطك التجاري.
              </p>

              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                {addons.map((addon) => (
                  <div
                    key={addon.code}
                    className="rounded-xl border border-slate-200 bg-white p-4"
                  >
                    <p className="text-sm font-semibold text-slate-600">
                      {addon.name}
                    </p>
                    <p className="mt-2 text-lg font-extrabold text-[#159B9B]">
                      {addon.priceEgp.toLocaleString("en-US")} {currencyLabel}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      {addon.billing === "monthly"
                        ? `${monthlyLabel}ًا`
                        : "حسب الاتفاق"}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="mt-5 text-center text-xs leading-6 text-slate-400">
            الأسعار والحدود المعروضة يتم جلبها من كتالوج الباقات المعتمد على
            المنصة، وقد تتغير وفق إعدادات مالك المنصة.
          </p>
        </div>
      </section>

      {/* CTA */}
      <section className="px-4 pb-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl overflow-hidden rounded-[2rem] bg-gradient-to-l from-[#142B45] to-[#117F82] px-6 py-14 text-center text-white sm:px-12">
          <span className="inline-flex rounded-full bg-white/15 p-3">
            <Zap size={25} />
          </span>
          <h2 className="mt-5 text-3xl font-extrabold sm:text-4xl">
            جاهز تنقل تجارتك لمستوى جديد؟
          </h2>
          <p className="mx-auto mt-4 max-w-2xl leading-8 text-teal-50">
            ابدأ بباقة Dokkan المجانية، ونظّم نشاطك التجاري وعملياتك خطوة
            بخطوة.
          </p>
          <Link
            href="/sign-up"
            className="mt-8 inline-flex items-center gap-2 rounded-xl bg-white px-7 py-4 font-extrabold text-[#117F82] transition hover:bg-teal-50"
          >
            أنشئ حسابك مجانًا <ArrowLeft size={18} />
          </Link>
        </div>
      </section>

      {/* FAQ */}
      <section
        id="faq"
        className="scroll-mt-24 bg-[#F5F7FA] px-4 py-20 sm:px-6 lg:px-8"
      >
        <div className="mx-auto max-w-3xl">
          <div className="text-center">
            <span className="text-sm font-extrabold text-[#159B9B]">
              هل لديك سؤال؟
            </span>
            <h2 className="mt-3 text-3xl font-extrabold text-[#142B45]">
              الأسئلة الشائعة
            </h2>
          </div>

          <div className="mt-10 space-y-3">
            {faqs.map((faq) => (
              <details
                key={faq.question}
                className="group rounded-2xl border border-slate-200 bg-white p-5"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-extrabold text-[#142B45]">
                  {faq.question}
                  <ChevronDown
                    size={19}
                    className="shrink-0 text-[#159B9B] transition group-open:rotate-180"
                  />
                </summary>
                <p className="mt-4 border-t border-slate-100 pt-4 text-sm leading-8 text-slate-500">
                  {faq.answer}
                </p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-[#142B45] px-4 py-12 text-white sm:px-6 lg:px-8">
        <div className="mx-auto grid max-w-7xl gap-10 md:grid-cols-2">
          <div>
            <Link href="/" className="inline-flex items-center gap-2">
              <span className="rounded-xl bg-[#159B9B] p-2">
                <Store size={21} />
              </span>
              <span className="text-2xl font-extrabold">DOKKAN</span>
            </Link>
            <p className="mt-4 max-w-md text-sm leading-8 text-slate-300">
              منصة عربية لإدارة الأنشطة التجارية والمتاجر والفروع والمبيعات
              والمخزون، تساعدك تنظم تجارتك وتتابعها من مكان واحد.
            </p>
          </div>

          <div className="flex flex-wrap content-start gap-x-7 gap-y-4 text-sm font-semibold text-slate-300 md:justify-end">
            <a href="#features" className="transition hover:text-[#39C6B5]">
              المميزات
            </a>
            <a href="#pricing" className="transition hover:text-[#39C6B5]">
              الباقات
            </a>
            <a href="#faq" className="transition hover:text-[#39C6B5]">
              الأسئلة الشائعة
            </a>
            <Link href="/login" className="transition hover:text-[#39C6B5]">
              تسجيل الدخول
            </Link>
            <Link href="/sign-up" className="transition hover:text-[#39C6B5]">
              إنشاء حساب
            </Link>
          </div>
        </div>

        <div className="mx-auto mt-10 max-w-7xl border-t border-white/10 pt-6 text-center text-xs text-slate-400">
          © {new Date().getFullYear()} DOKKAN. جميع الحقوق محفوظة.
        </div>
      </footer>
    </main>
  );
}
