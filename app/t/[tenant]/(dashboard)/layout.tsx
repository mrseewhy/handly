import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { EmailConfirmedNotice, VerifyEmailBanner } from "@/components/layout/verify-email-banner";
import { getActor } from "@/lib/data/dal/session";
import { listNotifications } from "@/lib/data/dal/people";
import { isStaff } from "@/lib/roles";

/**
 * Customer area. Requires a session; staff are redirected to their own
 * dashboard so the two shells never mix.
 */
export default async function UserDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // These layouts read the session and the database, so they can never be
  // prerendered. Without this, `next build` runs them and fails on missing env.
  await connection();

  const actor = await getActor();
  if (!actor) redirect("/sign-in?next=/dashboard");
  if (isStaff(actor.role)) redirect("/admin");

  const notifications = await listNotifications(8);

  return (
    <DashboardShell
      role="customer"
      user={actor}
      notifications={notifications}
      unansweredCount={0}
    >
      {/* useSearchParams in the notice needs a Suspense boundary. */}
      <Suspense fallback={null}>
        <EmailConfirmedNotice />
      </Suspense>
      {!actor.emailVerified && <VerifyEmailBanner email={actor.email} />}
      {children}
    </DashboardShell>
  );
}
