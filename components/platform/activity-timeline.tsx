import { ScrollText } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/page-header";
import { AuditDescription } from "@/components/platform/audit-description";
import type { AuditEntry } from "@/lib/data/dal/platform";
import { formatDateTime, formatDayGroup } from "@/lib/format";

/** Platform activity grouped by day. `mine` reads "You …", for a person's own activity. */
export function ActivityTimeline({
  entries,
  mine = false,
  emptyTitle,
  emptyDescription,
}: {
  entries: AuditEntry[];
  mine?: boolean;
  emptyTitle: string;
  emptyDescription: string;
}) {
  if (entries.length === 0) {
    return (
      <Card>
        <EmptyState icon={ScrollText} title={emptyTitle} description={emptyDescription} />
      </Card>
    );
  }

  const groups: Array<{ day: string; entries: AuditEntry[] }> = [];
  for (const entry of entries) {
    const day = formatDayGroup(entry.createdAt);
    const existing = groups.find((g) => g.day === day);
    if (existing) existing.entries.push(entry);
    else groups.push({ day, entries: [entry] });
  }

  return (
    <div className="space-y-6">
      {groups.map((group) => (
        <section key={group.day} aria-label={group.day}>
          <h2 className="mb-2 text-xs font-semibold text-subtle-foreground">{group.day}</h2>
          <Card>
            <CardContent className="p-0">
              <ol className="divide-y divide-border">
                {group.entries.map((entry) => (
                  <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 text-sm">
                    <AuditDescription entry={entry} mine={mine} />
                    <time dateTime={entry.createdAt} className="text-[13px] text-muted-foreground">
                      {formatDateTime(entry.createdAt)}
                    </time>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </section>
      ))}
    </div>
  );
}
