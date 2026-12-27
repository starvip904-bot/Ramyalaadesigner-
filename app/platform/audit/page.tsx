import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Activity, ArrowRight, ShieldCheck } from 'lucide-react'

import { getPlatformAuditEventsAction } from '@/app/actions/platform-audit'
import { requirePlatformOwner } from '@/lib/tenant-context'
import AuditManager from './audit-manager'

export const metadata = {
  title: 'سجل عمليات المنصة | DOKKAN Platform',
  description: 'مراجعة الإجراءات والتغييرات الإدارية على منصة دكان.',
}

export default async function PlatformAuditPage() {
  await requirePlatformOwner().catch(() => redirect('/dashboard'))

  const initialResult = await getPlatformAuditEventsAction({
    limit: 50,
    offset: 0,
  })

  return (
    <main
      dir="rtl"
      className="min-h-screen bg-[#F3F7F8] p-4 text-[#142B45] md:p-7"
    >
      <div className="mx-auto max-w-[1500px] space-y-6">
        <header className="overflow-hidden rounded-[28px] bg-gradient-to-l from-[#102A43] via-[#173D59] to-[#159B9B] p-6 text-white shadow-lg md:p-8">
          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-start">
            <div>
              <div className="flex items-center gap-2 text-sm font-extrabold text-[#B8F0E8]">
                <ShieldCheck size={19} />
                DOKKAN PLATFORM CONTROL
              </div>

              <h1 className="mt-4 flex items-center gap-3 text-3xl font-black">
                <Activity size={30} />
                سجل عمليات المنصة
              </h1>

              <p className="mt-3 max-w-2xl text-sm leading-7 text-white/80">
                متابعة الإجراءات الإدارية التي تمت على المتاجر
                والاشتراكات، مع عرض منفذ العملية وسببها والتغييرات
                المسجلة قبل التنفيذ وبعده.
              </p>
            </div>

            <Link
              href="/platform"
              className="inline-flex w-fit items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-3 text-sm font-bold transition hover:bg-white/20"
            >
              <ArrowRight size={17} />
              العودة للوحة المنصة
            </Link>
          </div>
        </header>

        <section className="rounded-[24px] border border-[#E1EAED] bg-white p-4 shadow-sm md:p-6">
          <AuditManager
            initialEvents={initialResult.events}
            initialTotalCount={initialResult.totalCount}
          />
        </section>

        <footer className="border-t border-[#DCE7E9] pt-4 text-xs leading-6 text-slate-500">
          سجل العمليات للعرض والمراجعة فقط. لا يمكن تعديل أو حذف
          الأحداث من هذه الصفحة، وتظل صلاحيات مالك المنصة مطبقة
          على جميع طلبات القراءة.
        </footer>
      </div>
    </main>
  )
}