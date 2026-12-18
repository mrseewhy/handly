import type { Metadata } from "next";
import { ActivityFeed } from "@/components/activity/activity-feed";
import { Breadcrumbs } from "@/components/ui/breadcrumb";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { listMyActivityPage } from "@/lib/data/dal/people";
import { requireStaffPage } from "@/lib/data/dal/session";

export const metadata: Metadata = {
  title: "My activity · Handly admin",
};

/** My activity: what the signed-in staff member did. Only they see it. */
export default async function MyActivityPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requireStaffPage();
  const { page } = await searchParams;
  const result = await listMyActivityPage(page);

  return (
    <div className="space-y-6">
      <PageHeader title="My activity" description="Everything you did in this workspace, newest first. Only you see this page." />
      <Breadcrumbs items={[{ label: "Dashboard", href: "/admin" }, { label: "My activity" }]} />
      <ActivityFeed
        entries={result.items}
        mine
        emptyTitle="Nothing yet"
        emptyDescription="Replies, ticket changes and admin actions you take appear here."
      />
      <Pagination page={result} basePath="/admin/my-activity" />
    </div>
  );
}
