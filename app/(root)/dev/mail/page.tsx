import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Inbox } from "lucide-react";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/page-header";
import { emailDriver, readOutbox } from "@/lib/email/send";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = {
  title: "Dev mail · Handly",
  robots: { index: false },
};

/**
 * Local development inbox: every email the app "sent" with the outbox
 * sender, newest first, with working links. Not found in production.
 */
export default async function DevMailPage() {
  await connection();
  if (process.env.NODE_ENV === "production" || emailDriver() !== "outbox") notFound();

  const emails = readOutbox();

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-10">
      <PageHeader
        title="Dev mail"
        description="Emails sent while EMAIL_DRIVER is “outbox” (the default in development). Kept in memory until the server restarts."
      />
      {emails.length === 0 ? (
        <Card>
          <EmptyState icon={Inbox} title="No emails yet" description="Invitations, password resets and email confirmations appear here." />
        </Card>
      ) : (
        <ul className="space-y-4">
          {emails.map((email) => (
            <li key={email.id}>
              <Card className="overflow-hidden">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3 text-sm">
                  <span>
                    <span className="font-medium">{email.subject}</span>
                    <span className="text-muted-foreground"> → {email.to}</span>
                  </span>
                  <span className="text-[13px] text-muted-foreground">
                    {email.tag} · {formatDateTime(email.sentAt)}
                  </span>
                </div>
                {/* The email's own HTML, isolated in a sandboxed frame. */}
                <iframe
                  title={email.subject}
                  // Links open in a new tab, as from a mail client.
                  srcDoc={email.html.replace("<body", '<base target="_blank"><body')}
                  sandbox="allow-popups allow-popups-to-escape-sandbox"
                  className="h-[420px] w-full bg-white"
                />
              </Card>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
