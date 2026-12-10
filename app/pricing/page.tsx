
import Link from "next/link";
import { ArrowLeft, Store } from "lucide-react";

import { createClient } from "@/lib/supabase/server";
import {
  PlanGrid,
  SubscriptionHero,
  type LandingCatalog,
  type LandingAddon,
} from "@/components/subscription-plans";

export const metadata = {
  title: "الخطط والأسعار | DOKKAN",
  description: "اختر خطة Dokkan المناسبة لإدارة نشاطك التجاري وفروعك.",
};

export default async function PricingPage() {
  let catalog: LandingCatalog | null = null;

  try {
    const supabase = await createClient();

    const { data, error } = await supabase.rpc(
      "dokkan_get_public_landing_plan_catalog",
    );

    if (!error && data && typeof data === "object" && data.plans) {
      catalog = data as LandingCatalog;
    } else if (error) {
      console.error("Pricing catalog error:", error.message);
    }
  } catch (error) {
    console.error("Pricing page catalog error:", error);
  }

  const addonOrder = [
    "extra_branch",
    "extra_user",
    "extra_storage_10gb",
  ];

  const addons: LandingAddon[] = catalog
    ? addonOrder
        .map((code) => catalog?.addons?.[code])
        .filter((addon): addon is LandingAddon => Boolean(addon))
    : [];

  return (
    <main
      className="min-h-screen bg-[#F5F7FA] px-4 py-6 text-slate-800 md:px-8 md:py-10"
      dir="rtl"
    >
      <div className="mx-auto flex max-w-7xl flex-col gap-8">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#159B9B] text-white">
              <Store size={22} />
            </span>
            <span className="text-xl font-extrabold text-[#142B45]">
              DOKKAN
            </span>
          </Link>

          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="rounded-xl px-4 py-2.5 text-sm font-bold text-[#142B45] transition hover:bg-white"
            >
              تسجيل الدخول
            </Link>

            <Link
              href="/sign-up"
              className="rounded-xl bg-[#159B9B] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#117F82]"
            >
              اشترك الآن
            </Link>
          </div>
        </header>

        <SubscriptionHero
          eyebrow="خطط مرنة لنمو تجارتك"
          title="اختر الباقة التي تناسب نشاطك"
          description="اختر الباقة المدفوعة المناسبة لنشاطك التجاري، ووسّع إمكانياتك مع نمو فريقك وفروعك. الأسعار والحدود يتم جلبها مباشرة من كتالوج المنصة المعتمد."
        />

        <section>
          <div className="mb-6 text-center">
            <h2 className="text-2xl font-extrabold text-[#142B45]">
              باقات Dokkan المدفوعة
            </h2>
            <p className="mt-2 text-sm leading-7 text-slate-500">
              اختر اشتراكك المناسب، ويتم تفعيل المتجر بعد مراجعة واعتماد طلب الدفع.
            </p>
          </div>

          {catalog && Object.keys(catalog.plans || {}).length > 0 ? (
            <PlanGrid catalog={catalog} />
          ) : (
            <div className="rounded-3xl border border-slate-200 bg-white px-6 py-12 text-center">
              <Store className="mx-auto text-[#159B9B]" size={36} />

              <h3 className="mt-4 text-lg font-extrabold text-[#142B45]">
                تعذر تحميل الباقات والأسعار حاليًا
              </h3>

              <p className="mt-2 text-sm leading-7 text-slate-500">
                حاول مرة أخرى لاحقًا، أو تواصل مع إدارة المنصة.
              </p>

              <Link
                href="/sign-up"
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#159B9B] px-6 py-3 text-sm font-bold text-white hover:bg-[#117F82]"
              >
                إنشاء حساب <ArrowLeft size={17} />
              </Link>
            </div>
          )}
        </section>

        {catalog && addons.length > 0 && (
          <section className="rounded-3xl border border-slate-200 bg-white p-6">
            <div>
              <h2 className="text-xl font-extrabold text-[#142B45]">
                إضافات اختيارية
              </h2>

              <p className="mt-2 text-sm leading-7 text-slate-500">
                أضف الموارد التي يحتاجها نشاطك دون تغيير الباقة الأساسية.
              </p>
            </div>

            <div className="mt-6 grid gap-4 sm:grid-cols-3">
              {addons.map((addon) => (
                <div
                  key={addon.code}
                  className="rounded-2xl border border-slate-200 bg-[#F5F7FA] p-5"
                >
                  <h3 className="font-bold text-[#142B45]">
                    {addon.name}
                  </h3>

                  <p className="mt-3 text-2xl font-extrabold text-[#159B9B]">
                    {addon.priceEgp.toLocaleString("en-US")}{" "}
                    {catalog.currencyLabel || "جنيه"}
                  </p>

                  <p className="mt-1 text-xs text-slate-500">
                    {addon.billing === "monthly" ? "شهريًا" : "حسب الاتفاق"}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

        <p className="text-center text-xs leading-6 text-slate-400">
          الأسعار والحدود المعروضة تُجلب من إعدادات مالك المنصة، وقد تتغير
          وفق التحديثات المعتمدة.
        </p>
      </div>
    </main>
  );
}
