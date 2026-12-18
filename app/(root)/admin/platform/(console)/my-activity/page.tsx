import { ActivityTimeline } from "@/components/platform/activity-timeline";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { listMyPlatformActivity } from "@/lib/data/dal/platform";
import { PLATFORM_MY_ACTIVITY } from "@/lib/platform-paths";

/** My activity: what the signed-in staff member did in the console. Only they see it. */
export default async function PlatformMyActivityPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { page } = await searchParams;
  const entries = await listMyPlatformActivity(page);

  return (
    <div className="space-y-6">
      <PageHeader title="My activity" description="Everything you did in this console, newest first. Only you see this page." />
      <ActivityTimeline
        entries={entries.items}
        mine
        emptyTitle="Nothing yet"
        emptyDescription="Organisation and staff changes you make appear here."
      />
      <Pagination page={entries} basePath={PLATFORM_MY_ACTIVITY} />
    </div>
  );
}
