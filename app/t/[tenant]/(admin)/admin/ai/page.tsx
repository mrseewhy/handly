import type { Metadata } from "next";
import { AiSettings } from "@/components/admin/ai-settings";
import { Breadcrumbs } from "@/components/ui/breadcrumb";
import { PageHeader } from "@/components/ui/page-header";
import { getAiState } from "@/lib/data/dal/ai";
import { requirePeopleManagerPage } from "@/lib/data/dal/session";

export const metadata: Metadata = {
  title: "AI · Handly admin",
};

/** The workspace's AI switch (docs/ai.md). Owner or admin only. */
export default async function AiSettingsPage() {
  const actor = await requirePeopleManagerPage();
  const state = await getAiState(actor.organizationId);

  return (
    <div className="space-y-6">
      <PageHeader title="AI" description="Triage suggestions and reply drafts for your team." />
      <Breadcrumbs items={[{ label: "Dashboard", href: "/admin" }, { label: "AI" }]} />
      <AiSettings state={state} />
    </div>
  );
}
