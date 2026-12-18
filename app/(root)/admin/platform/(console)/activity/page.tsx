import { ActivityTimeline } from "@/components/platform/activity-timeline";
import { PersonFilter } from "@/components/activity/person-filter";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { listPlatformActivity, listPlatformActivityPeople, requirePlatformAdminPage } from "@/lib/data/dal/platform";
import { PLATFORM_ACTIVITY } from "@/lib/platform-paths";

/**
 * Platform activity: every organisation and staff change, by everyone, newest
 * first. Admins only; managers see their own on My activity.
 */
export default async function PlatformActivityPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; person?: string }>;
}) {
  await requirePlatformAdminPage(PLATFORM_ACTIVITY);
  const { page, person } = await searchParams;
  const people = await listPlatformActivityPeople();
  const selected = people.find((p) => p.id === person);
  const entries = await listPlatformActivity(page, selected?.id);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform activity"
        description={
          selected
            ? `Everything ${selected.name} did on the platform, newest first.`
            : "Organisation sign-ups and every change made in this console, by everyone. Only admins see this page."
        }
      />

      <PersonFilter
        people={people.map((p) => ({ id: p.id, name: p.staff ? p.name : `${p.name} (organisation owner)` }))}
        selected={selected?.id}
        action={PLATFORM_ACTIVITY}
      />

      <ActivityTimeline
        entries={entries.items}
        emptyTitle={selected ? `No activity from ${selected.name} yet` : "Nothing yet"}
        emptyDescription="Platform events appear here as they happen."
      />

      <Pagination page={entries} basePath={PLATFORM_ACTIVITY} query={{ person: selected?.id }} />
    </div>
  );
}
