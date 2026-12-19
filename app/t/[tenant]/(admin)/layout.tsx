import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { EmailConfirmedNotice, VerifyEmailBanner } from "@/components/layout/verify-email-banner";
import { getActor } from "@/lib/data/dal/session";
import { getQueueCounts } from "@/lib/data/dal/tickets";
import { listNotifications } from "@/lib/data/dal/people";
import { isStaff } from "@/lib/roles";

export const metadata: Metadata = {
  title: "Admin · Handly",
};

/** Staff area (owner, admin, agent). Customers are sent back to their own dashboard. */
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // These layouts read the session and the database, so they can never be
  // prerendered. Without this, `next build` runs them and fails on missing env.
  await connection();

  const actor = await getActor();
  if (!actor) redirect("/sign-in?next=/admin");
  if (!isStaff(actor.role)) redirect("/dashboard");

  const [counts, notifications] = await Promise.all([
    getQueueCounts(),
    listNotifications(8),
  ]);

  return (
    <DashboardShell
      role="admin"
      user={actor}
      notifications={notifications}
      unansweredCount={counts.unanswered}
    >
      {/* useSearchParams in the notice needs a Suspense boundary. */}
      <Suspense fallback={null}>
        <EmailConfirmedNotice staff />
      </Suspense>
      {!actor.emailVerified && <VerifyEmailBanner email={actor.email} staff />}
      {children}
    </DashboardShell>
  );
}
