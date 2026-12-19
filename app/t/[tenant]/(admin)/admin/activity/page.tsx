import type { Metadata } from "next";
import { ActivityFeed } from "@/components/activity/activity-feed";
import { PersonFilter } from "@/components/activity/person-filter";
import { Breadcrumbs } from "@/components/ui/breadcrumb";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { listActivity, listActivityPeople } from "@/lib/data/dal/people";
import { requirePeopleManagerPage } from "@/lib/data/dal/session";

export const metadata: Metadata = {
  title: "Workspace activity · Handly admin",
};

/**
 * Workspace activity: what everyone in the workspace did, for owners and
 * admins. Agents and customers see only their own, on My activity.
 */
export default async function WorkspaceActivityPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; person?: string }>;
}) {
  await requirePeopleManagerPage();
  const { page, person } = await searchParams;
  const people = await listActivityPeople();
  // Only filter by someone who is actually in this workspace's list.
  const selected = people.find((p) => p.id === person);
  const result = await listActivity(page, selected?.id);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workspace activity"
        description={
          selected
            ? `Everything ${selected.name} did in this workspace, newest first.`
            : "Every ticket, reply and admin action in this workspace, by everyone. Only owners and admins see this page."
        }
      />

      <Breadcrumbs items={[{ label: "Dashboard", href: "/admin" }, { label: "Workspace activity" }]} />

      <PersonFilter people={people} selected={selected?.id} action="/admin/activity" />

      <ActivityFeed
        entries={result.items}
        emptyTitle={selected ? `No activity from ${selected.name} yet` : "No activity yet"}
        emptyDescription="Tickets, replies and admin actions appear here as they happen."
      />

      <Pagination page={result} basePath="/admin/activity" query={{ person: selected?.id }} />
    </div>
  );
}
