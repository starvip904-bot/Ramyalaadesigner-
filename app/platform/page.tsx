import {
  Building2,
  CreditCard,
  FileCheck,
  ShieldCheck,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import {
  PlanGrid,
  SubscriptionHero,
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
  }[] = [
    {
      label: "المتاجر",
      value: stats.stores ?? 0,
      icon: Building2,
    },
    {
      label: "المستخدمون",
      value: stats.users ?? 0,
      icon: Users,
    },
    {
      label: "العضويات",
      value: stats.memberships ?? 0,
      icon: Users,
    },
    {
      label: "الاشتراكات النشطة",
      value: stats.active_subscriptions ?? 0,
      icon: CreditCard,
    },
    {
      label: "الإيرادات المعتمدة",
      value: `${Number(stats.revenue_egp || 0).toLocaleString("ar-EG")} ج.م`,
      icon: CreditCard,
    },
  ];

  return (
    <main
      className="min-h-screen bg-[#F5F7FA] p-4 text-[#142B45] md:p-8"
      dir="rtl"
    >
      <div className="mx-auto flex max-w-[1500px] flex-col gap-8">
        <header className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-[#159B9B]">
              <ShieldCheck size={18} />
              DOKKAN Platform
            </div>

            <h1 className="mt-3 text-3xl font-extrabold tracking-tight">
              إدارة المنصة والاشتراكات
            </h1>

            <p className="mt-2 text-sm text-slate-500">
              لوحة تحكم مالك المنصة لمتابعة المتاجر والخطط وطلبات الاشتراك.
            </p>
          </div>

          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-700">
            صلاحية مالك المنصة مفعّلة
          </span>
        </header>

        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {statCards.map(({ label, value, icon: Icon }) => (
            <div
              key={label}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <p className="text-sm text-slate-500">{label}</p>
                <span className="flex size-9 items-center justify-center rounded-xl bg-[#EAF8F6] text-[#159B9B]">
                  <Icon size={19} />
                </span>
              </div>

              <p className="mt-4 text-2xl font-extrabold">{value}</p>
            </div>
          ))}
        </section>

        <Link
          href="/platform/subscription-requests"
          className="flex flex-col justify-between gap-4 rounded-2xl border border-[#B8E5DF] bg-white p-6 shadow-sm transition hover:border-[#159B9B] sm:flex-row sm:items-center"
        >
          <div className="flex items-center gap-4">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-[#EAF8F6] text-[#159B9B]">
              <FileCheck size={24} />
            </span>

            <div>
              <h2 className="text-lg font-extrabold">
                مراجعة طلبات الاشتراك
              </h2>

              <p className="mt-1 text-sm leading-6 text-slate-500">
                فتح إثباتات التحويل ومراجعة المبالغ واعتماد أو رفض الطلبات.
              </p>
            </div>
          </div>

          <span className="flex items-center gap-2 self-start rounded-xl bg-[#142B45] px-5 py-3 text-sm font-bold text-white sm:self-auto">
            الطلبات قيد المراجعة
            <span className="rounded-lg bg-white/15 px-2 py-1">
              {requests.length.toLocaleString("ar-EG")}
            </span>
          </span>
        </Link>

        <section className="rounded-[1.5rem] border border-slate-200 bg-white p-6">
          <div className="mb-5 flex flex-col justify-between gap-2 md:flex-row md:items-end">
            <div>
              <h2 className="text-xl font-extrabold">كتالوج الخطط</h2>

              <p className="mt-1 text-sm text-slate-500">
                عرض الخطط والأسعار والحدود المعتمدة حاليًا على المنصة.
              </p>
            </div>

            <Link
              href="/platform/plans"
              className="inline-flex items-center justify-center rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-[#142B45] transition hover:border-[#159B9B] hover:bg-[#EAF8F6]"
            >
              إدارة الخطط والأسعار
            </Link>
          </div>

          {catalog ? (
            <PlanGrid catalog={catalog} />
          ) : (
            <p className="rounded-xl bg-amber-50 p-4 text-sm leading-7 text-amber-800">
              تعذر تحميل كتالوج الخطط حاليًا. يمكنك متابعة إدارة الأسعار من
              صفحة إعدادات الخطط.
            </p>
          )}
        </section>

        <section className="overflow-hidden rounded-[1.5rem] border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 p-6">
            <h2 className="text-xl font-extrabold">
              متابعة اشتراكات المتاجر
            </h2>

            <p className="mt-1 text-sm text-slate-500">
              قائمة المتاجر الحالية مع حالة الخطة والعضويات.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-right text-sm">
              <thead className="bg-slate-50 text-slate-500">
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
                  <tr key={store.id} className="border-t border-slate-100">
                    <td className="p-4 font-bold">{store.name}</td>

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
                          : store.subscription_status || "بدون اشتراك"}
                      </span>
                    </td>

                    <td className="p-4 font-bold text-[#159B9B]">
                      {store.plan_code || "غير محددة"}
                    </td>

                    <td className="p-4">{store.member_count}</td>

                    <td className="p-4 text-slate-500">
                      {new Date(store.created_at).toLocaleDateString("ar-EG")}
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
        </section>
      </div>
    </main>
  );
}