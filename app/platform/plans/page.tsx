
import PlatformPlanSettingsEditor from '@/components/platform-plan-settings-editor'
import { requirePlatformOwner } from '@/lib/tenant-context'

export default async function PlatformPlansPage() {
  await requirePlatformOwner()

  return (
    <main className="space-y-6">
      <header className="rounded-3xl bg-slate-950 p-6 text-white shadow-lg md:p-8">
        <p className="text-sm font-bold text-blue-300">
          DOKKAN PLATFORM
        </p>

        <h1 className="mt-3 text-2xl font-extrabold md:text-3xl">
          إدارة الخطط والأسعار
        </h1>

        <p className="mt-3 text-sm leading-7 text-slate-300">
          التحكم في أسعار الاشتراكات وحدود الخطط والمميزات
          والإضافات الخاصة بمنصة دكان.
        </p>
      </header>

      <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-5">
        <PlatformPlanSettingsEditor />
      </div>
    </main>
  )
}
