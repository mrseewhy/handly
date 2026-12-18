import { Inbox } from "lucide-react";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/page-header";
import { MessageActions } from "@/components/platform/message-actions";
import { listContactMessages } from "@/lib/data/dal/platform";
import { cn } from "@/lib/cn";
import { formatDateTime, formatRelativeTime } from "@/lib/format";

const TOPIC_LABELS: Record<string, string> = {
  sales: "Sales and pricing",
  support: "Product support",
  migration: "Moving to Handly",
  other: "Something else",
};

/** Messages sent to Handly through the marketing site's contact form. */
export default async function PlatformMessagesPage() {
  const messages = await listContactMessages();
  const unhandled = messages.filter((m) => !m.handledAt).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Messages"
        description={
          messages.length === 0
            ? "From the contact form on the marketing site."
            : `${messages.length} message${messages.length === 1 ? "" : "s"}, ${unhandled} unhandled. From the contact form on the marketing site.`
        }
      />

      {messages.length === 0 ? (
        <Card>
          <EmptyState icon={Inbox} title="No messages yet" description="Messages sent through the contact form appear here." />
        </Card>
      ) : (
        <ul className="space-y-3">
          {messages.map((message) => (
            <li key={message.id}>
              <Card className={cn("p-4", message.handledAt && "opacity-60")}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{message.name}</span>
                      <a
                        href={`mailto:${message.email}`}
                        className="font-mono text-[13px] text-primary hover:underline underline-offset-4"
                      >
                        {message.email}
                      </a>
                      <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                        {TOPIC_LABELS[message.topic] ?? message.topic}
                      </span>
                    </p>
                    <p className="mt-2 whitespace-pre-wrap text-sm">{message.message}</p>
                    <p className="mt-2 text-[13px] text-subtle-foreground">
                      Sent {formatDateTime(message.createdAt)} · {formatRelativeTime(message.createdAt)}
                    </p>
                  </div>
                  <MessageActions message={message} />
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
