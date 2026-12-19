import Link from "next/link";
import {
  CircleAlert,
  CircleDot,
  Info,
  KeyRound,
  MessageSquareText,
  ScrollText,
  ShieldCheck,
  UserCog,
} from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/page-header";
import { formatDateTime, formatDayGroup, formatRelativeTime } from "@/lib/format";
import type { ActivityView } from "@/lib/data/dal/people";

const kindMeta = {
  ticket_created: { icon: CircleDot, color: "text-info" },
  reply: { icon: MessageSquareText, color: "text-primary" },
  status_change: { icon: Info, color: "text-warning" },
  assignment: { icon: UserCog, color: "text-muted-foreground" },
  admin: { icon: ShieldCheck, color: "text-success" },
  auth: { icon: KeyRound, color: "text-muted-foreground" },
  user_admin: { icon: CircleAlert, color: "text-danger" },
} as const;

function initials(name: string): string {
  return name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2);
}

/**
 * A workspace activity timeline, grouped by day. `mine` drops the avatar and
 * reads "You …", for a person's own activity.
 */
export function ActivityFeed({
  entries,
  mine = false,
  emptyTitle,
  emptyDescription,
}: {
  entries: ActivityView[];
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

  // Group entries by day (already sorted newest first).
  const groups: Array<{ day: string; entries: ActivityView[] }> = [];
  for (const entry of entries) {
    const day = formatDayGroup(entry.at);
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
                {group.entries.map((entry) => {
                  const meta = kindMeta[entry.kind];
                  const Icon = meta.icon;
                  const [targetId, targetTitle] = entry.target.split(" · ");
                  const isTicketTarget = targetId.startsWith("HND-");
                  return (
                    <li key={entry.id} className="flex items-start gap-3 px-4 py-3">
                      {!mine && <Avatar initials={initials(entry.actorName)} size="sm" />}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm leading-snug">
                          <span className="font-medium">{mine ? "You" : entry.actorName}</span>{" "}
                          <span className="text-muted-foreground">{entry.action}</span>{" "}
                          {isTicketTarget && entry.href ? (
                            <Link
                              href={entry.href}
                              className="font-mono text-[13px] text-primary hover:underline underline-offset-4"
                            >
                              {targetId}
                            </Link>
                          ) : (
                            <span className="font-medium">{entry.target}</span>
                          )}
                          {isTicketTarget && entry.href && targetTitle && (
                            <span className="text-muted-foreground">: {targetTitle}</span>
                          )}
                        </p>
                        <time
                          dateTime={entry.at}
                          title={formatDateTime(entry.at)}
                          className="text-xs text-subtle-foreground"
                        >
                          {formatRelativeTime(entry.at)}
                        </time>
                      </div>
                      <Icon className={`mt-1 h-4 w-4 shrink-0 ${meta.color}`} aria-hidden />
                    </li>
                  );
                })}
              </ol>
            </CardContent>
          </Card>
        </section>
      ))}
    </div>
  );
}
