import { ScrollText } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { AuditDescription } from "@/components/platform/audit-description";
import { listAuditLog } from "@/lib/data/dal/platform";
import { PLATFORM_AUDIT } from "@/lib/platform-paths";
import { formatDateTime } from "@/lib/format";

/** Every organisation and staff change, newest first. */
export default async function PlatformAuditPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const { page } = await searchParams;
  const entries = await listAuditLog(page);

  return (
    <div className="space-y-6">
      <PageHeader title="Audit log" description="Organisation sign-ups and every change made in this console, to organisations and to staff." />

      <Card>
        <CardContent className="p-0">
          {entries.items.length === 0 ? (
            <EmptyState icon={ScrollText} title="Nothing yet" description="Platform events appear here." />
          ) : (
            <ol className="divide-y divide-border">
              {entries.items.map((entry) => (
                <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 text-sm">
                  <AuditDescription entry={entry} />
                  <span className="text-[13px] text-muted-foreground">{formatDateTime(entry.createdAt)}</span>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>

      <Pagination page={entries} basePath={PLATFORM_AUDIT} />
    </div>
  );
}
