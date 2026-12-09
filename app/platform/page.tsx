
import {
  Activity,
  Banknote,
  Building2,
  CheckCircle2,
  CreditCard,
  FileCheck,
  Headset,
  LayoutDashboard,
  LockKeyhole,
  Percent,
  Settings2,
  ShieldCheck,
  Users,
  Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import {
  PlanGrid,
  type LandingCatalog,
} from "@/components/subscription-plans";
import { getPlatformSubscriptionRequestsAction } from "@/app/actions/subscription-requests";
import { requirePlatformOwner } from "@/lib/tenant-context";

type PlatformStore = {
  id: string;
  name: string;
  subscription_status: string | null;
  plan_code: string | null;
  member_count: number;
  created_at: string;
};

type ModuleItem = {
  title: string;
  description: string;
  href?: string;
  icon: LucideIcon;
  available: boolean;
};

const modules: ModuleItem[] = [
  {
    title: "نظرة عامة",
    description: "مؤشرات المنصة ومتابعة الأداء والمتاجر.",
    href: "/platform",
    icon: LayoutDashboard,
    available: true,
  },
  {
    title: "إدارة المتاجر",
    description: "متابعة المتاجر المسجلة وخططها وحالة اشتراكها.",
    href: "#stores",
    icon: Building2,
    available: true,
  },
  {
    title: "طلبات الدفع",
    description: "مراجعة إثباتات التحويل واعتماد أو رفض الطلبات.",
    href: "/platform/subscription-requests",
    icon: FileCheck,
    available: true,
  },
  {
    title: "الخطط والأسعار",
    description: "تعديل أسعار الباقات وحدودها ومميزاتها.",
    href: "/platform/plans",
    icon: CreditCard,
    available: true,
  },
  {
    title: "المشتركون والاشتراكات",
    description: "إدارة مدد الاشتراك والتجديد والإلغاء.",
    icon: Users,
    available: false,
  },
  {
    title: "الإيرادات والمدفوعات",
    description: "تقارير التحصيل وسجل المدفوعات.",
    icon: Wallet,
    available: false,
  },
  {
    title: "الكوبونات والعروض",
    description: "إنشاء أكواد الخصم والحملات الترويجية.",
    icon: Percent,
    available: false,
  },
  {
    title: "الدعم الفني",
    description: "استقبال ومتابعة تذاكر المتاجر.",
    icon: Headset,
    available: false,
  },
  {
    title: "المستخدمون والصلاحيات",
    description: "حسابات مالكي المتاجر وصلاحيات إدارة المنصة.",
    icon: LockKeyhole,
    available: false,
  },
  {
    title: "سجل عمليات المنصة",
    description: "مراجعة التغييرات والإجراءات الإدارية.",
    icon: Activity,
    available: false,
  },
  {
    title: "إعدادات المنصة",
    description: "إعدادات التشغيل والسياسات العامة.",
    icon: Settings2,
    available: false,
  },
];

export default async function PlatformPage() {
  const { supabase } = await requirePlatformOwner().catch(() =>
    redirect("/dashboard"),
  );

  const [
    { data: overview, error: overviewError },
    { data: stores, error: storesError },
    requests,
    { data: catalogData, error: catalogError },
  ] = await Promise.all([
    supabase.rpc("dokkan_platform_overview"),
    supabase.rpc("dokkan_platform_stores"),
    getPlatformSubscriptionRequestsAction("pending"),
    supabase.rpc("dokkan_get_public_landing_plan_catalog"),
  ]);

  if (overviewError || storesError) {
    throw new Error("تعذر تحميل بيانات لوحة المنصة.");
  }

  const platformStores = (stores ?? []) as PlatformStore[];
  const stats = (overview ?? {}) as Record<string, number>;

  const catalog: LandingCatalog | null =
    !catalogError &&
    catalogData &&
    typeof catalogData === "object" &&
    "plans" in catalogData
      ? (catalogData as LandingCatalog)
      : null;

  const statCards: {
    label: string;
    value: string | number;
    icon: LucideIcon;
    accent: string;
  }[] = [
    {
      label: "إجمالي المتاجر",
      value: stats.stores ?? 0,
      icon: Building2,
      accent: "bg-[#E7F7F5] text-[#159B9B]",
    },
    {
      label: "المستخدمون",
      value: stats.users ?? 0,
      icon: Users,
      accent: "bg-blue-50 text-[#244765]",
    },
    {
      label: "العضويات",
      value: stats.memberships ?? 0,
      icon: Users,
      accent: "bg-indigo-50 text-indigo-700",
    },
    {
      label: "الاشتراكات النشطة",
      value: stats.active_subscriptions ?? 0,
      icon: CreditCard,
      accent: "bg-emerald-50 text-emerald-700",
    },
    {
      label: "الإيرادات المعتمدة",
      value: `${Number(
        stats.revenue_egp || 0,
      ).toLocaleString("ar-EG")} ج.م`,
      icon: Banknote,
      accent: "bg-amber-50 text-amber-700",
    },
  ];

  return (
    <main
      className="min-h-screen bg-[#F3F7F8] text-[#142B45]"
      dir="rtl"
    >
      <div className="mx-auto flex max-w-[1600px] flex-col gap-6 p-4 md:p-7">
        {/* Header */}
        <header className="overflow-hidden rounded-[28px] bg-gradient-to-l from-[#102A43] via-[#173D59] to-[#159B9B] p-6 text-white shadow-lg md:p-8">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div>
              <div className="flex items-center gap-2 text-sm font-extrabold tracking-wide text-[#B8F0E8]">
                <ShieldCheck size={19} />
                DOKKAN PLATFORM CONTROL
              </div>

              <h1 className="mt-4 text-3xl font-black md:text-4xl">
                مركز إدارة منصة دكان
              </h1>

              <p className="mt-3 max-w-2xl text-sm leading-7 text-white/75">
                إدارة ومتابعة المتاجر والاشتراكات والمدفوعات وإعدادات
                المنصة من مكان واحد.
              </p>
            </div>

            <div className="flex w-fit items-center gap-2 rounded-2xl border border-white/20 bg-white/10 px-4 py-3 text-sm font-bold backdrop-blur">
              <CheckCircle2
                size={18}
                className="text-[#B8F0E8]"
              />
              صلاحية مالك المنصة مفعّلة
            </div>
          </div>
        </header>

        {/* Statistics */}
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {statCards.map(
            ({ label, value, icon: Icon, accent }) => (
              <article
                key={label}
                className="rounded-2xl border border-[#E1EAED] bg-white p-5 shadow-sm"
              >
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold text-slate-500">
                    {label}
                  </p>

                  <span
                    className={`flex size-11 items-center justify-center rounded-2xl ${accent}`}
                  >
                    <Icon size={21} />
                  </span>
                </div>

                <p className="mt-4 text-2xl font-black tabular-nums">
                  {value}
                </p>
              </article>
            ),
          )}
        </section>

        {/* Platform Modules */}
        <section aria-labelledby="modules-heading">
          <div className="mb-4 flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
            <div>
              <h2
                id="modules-heading"
                className="text-xl font-black"
              >
                أقسام إدارة المنصة
              </h2>

              <p className="mt-1 text-sm text-slate-500">
                الأقسام المتاحة تفتح صفحاتها الفعلية، والأقسام قيد
                التجهيز موضحة بوضوح.
              </p>
            </div>

            <span className="w-fit rounded-full bg-[#E4F5F2] px-3 py-1.5 text-xs font-bold text-[#117F80]">
              {modules.filter((item) => item.available).length}{" "}
              أقسام متاحة حاليًا
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {modules.map(
              ({
                title,
                description,
                href,
                icon: Icon,
                available,
              }) => {
                const card = (
                  <div
                    className={`flex h-full min-h-[150px] flex-col rounded-2xl border bg-white p-5 shadow-sm transition ${
                      available
                        ? "border-[#D8E8E8] hover:-translate-y-0.5 hover:border-[#159B9B] hover:shadow-md"
                        : "border-slate-200 opacity-75"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span
                        className={`flex size-11 items-center justify-center rounded-xl ${
                          available
                            ? "bg-[#E7F7F5] text-[#159B9B]"
                            : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        <Icon size={21} />
                      </span>

                      <span
                        className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                          available
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        {available ? "متاح" : "قريبًا"}
                      </span>
                    </div>

                    <h3 className="mt-4 font-extrabold">
                      {title}
                    </h3>

                    <p className="mt-1 text-xs leading-6 text-slate-500">
                      {description}
                    </p>
                  </div>
                );

                return available && href ? (
                  <Link
                    key={title}
                    href={href}
                    className="block rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#159B9B]"
                  >
                    {card}
                  </Link>
                ) : (
                  <div key={title}>{card}</div>
                );
              },
            )}
          </div>
        </section>

        {/* Stores and Management */}
        <section className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
          <div
            id="stores"
            className="overflow-hidden rounded-[24px] border border-[#E1EAED] bg-white shadow-sm"
          >
            <div className="flex flex-col justify-between gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-lg font-black">
                  إدارة ومتابعة المتاجر
                </h2>

                <p className="mt-1 text-sm text-slate-500">
                  بيانات المتاجر وحالة الاشتراك والخطة وعدد الأعضاء.
                </p>
              </div>

              <span className="w-fit rounded-xl bg-[#E7F7F5] px-3 py-2 text-xs font-bold text-[#117F80]">
                {platformStores.length.toLocaleString("ar-EG")} متجر
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[650px] text-right text-sm">
                <thead className="bg-[#F7FAFA] text-slate-500">
                  <tr>
                    <th className="p-4 font-bold">المتجر</th>
                    <th className="p-4 font-bold">الحالة</th>
                    <th className="p-4 font-bold">الخطة</th>
                    <th className="p-4 font-bold">الأعضاء</th>
                    <th className="p-4 font-bold">تاريخ الإنشاء</th>
                  </tr>
                </thead>

                <tbody>
                  {platformStores.map((store) => (
                    <tr
                      key={store.id}
                      className="border-t border-slate-100"
                    >
                      <td className="p-4 font-extrabold">
                        {store.name}
                      </td>

                      <td className="p-4">
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-bold ${
                            store.subscription_status === "active"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {store.subscription_status === "active"
                            ? "نشط"
                            : store.subscription_status ||
                              "بدون اشتراك"}
                        </span>
                      </td>

                      <td className="p-4 font-bold text-[#159B9B]">
                        {store.plan_code || "غير محددة"}
                      </td>

                      <td className="p-4 tabular-nums">
                        {store.member_count}
                      </td>

                      <td className="p-4 text-slate-500">
                        {new Date(
                          store.created_at,
                        ).toLocaleDateString("ar-EG")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {!platformStores.length && (
                <p className="p-8 text-center text-sm text-slate-500">
                  لا توجد متاجر مسجلة.
                </p>
              )}
            </div>
          </div>

          {/* Requests and Plans */}
          <div className="flex flex-col gap-5">
            <Link
              href="/platform/subscription-requests"
              className="rounded-[24px] border border-[#B8E5DF] bg-white p-5 shadow-sm transition hover:border-[#159B9B] hover:shadow-md"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="flex size-12 items-center justify-center rounded-2xl bg-[#E7F7F5] text-[#159B9B]">
                  <FileCheck size={24} />
                </span>

                <span className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-700">
                  {requests.length.toLocaleString("ar-EG")} طلب معلق
                </span>
              </div>

              <h2 className="mt-4 text-lg font-black">
                مراجعة طلبات الاشتراك
              </h2>

              <p className="mt-2 text-sm leading-6 text-slate-500">
                فتح إثباتات التحويل ومراجعة المبالغ واعتماد أو رفض
                الطلبات.
              </p>

              <span className="mt-4 inline-flex rounded-xl bg-[#142B45] px-4 py-2.5 text-sm font-bold text-white">
                فتح الطلبات
              </span>
            </Link>

            <div className="rounded-[24px] border border-[#E1EAED] bg-white p-5 shadow-sm">
              <div className="flex items-center gap-3">
                <span className="flex size-11 items-center justify-center rounded-xl bg-[#E7F7F5] text-[#159B9B]">
                  <CreditCard size={21} />
                </span>

                <div>
                  <h2 className="font-black">
                    الخطط والأسعار
                  </h2>

                  <p className="text-xs text-slate-500">
                    الكتالوج الحالي للخطط
                  </p>
                </div>
              </div>

              {catalog ? (
                <div className="mt-4">
                  <PlanGrid catalog={catalog} />
                </div>
              ) : (
                <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm leading-6 text-amber-800">
                  تعذر تحميل كتالوج الخطط حاليًا.
                </p>
              )}

              <Link
                href="/platform/plans"
                className="mt-4 inline-flex rounded-xl border border-[#159B9B] px-4 py-2.5 text-sm font-bold text-[#117F80] transition hover:bg-[#E7F7F5]"
              >
                إدارة الخطط والأسعار
              </Link>
            </div>
          </div>
        </section>

        <footer className="flex flex-col justify-between gap-2 border-t border-[#DCE7E9] px-1 pt-4 text-xs text-slate-500 sm:flex-row">
          <span>DOKKAN Platform · مركز إدارة المنصة</span>

          <span>
            تظل صلاحيات مالك المنصة مطبقة على جميع صفحات الإدارة.
          </span>
        </footer>
      </div>
    </main>
  );
}
