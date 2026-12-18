import type { Metadata } from "next";
import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";
import { Card, CardContent } from "@/components/ui/card";
import { Logo } from "@/components/ui/logo";
import { AcceptAsSignedIn, AcceptWithNewAccount } from "@/components/auth/accept-invitation";
import { findInvitationByToken } from "@/lib/data/dal/invitations";
import { getActor } from "@/lib/data/dal/session";

export const metadata: Metadata = {
  title: "Join the team · Handly",
};

/**
 * Landing page for a staff invitation link (docs/multi-tenancy.md §5.5).
 *
 * - New to the workspace: choose a name and password, then land signed in.
 * - Already has an account here: sign in as that account and accept.
 * Tokens from other workspaces, used or expired links all end in a plain
 * explanation, never in an error page.
 */
export default async function InvitationPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const [invitation, actor] = await Promise.all([findInvitationByToken(token), getActor()]);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 items-center justify-between border-b border-border bg-surface px-4 md:px-6">
        <Logo />
        <ThemeToggle />
      </header>

      <main className="flex flex-1 items-start justify-center px-4 py-12">
        <div className="w-full max-w-sm space-y-6">
          {invitation.status === "open" ? (
            <>
              <div className="space-y-1 text-center">
                <h1 className="text-2xl font-semibold tracking-tight">
                  Join {invitation.workspace} on Handly
                </h1>
                <p className="text-sm text-muted-foreground">
                  You have been invited as {invitation.role === "admin" ? "an admin" : "an agent"}.
                </p>
              </div>
              <Card>
                <CardContent className="p-6">
                  {!invitation.existingAccount ? (
                    <AcceptWithNewAccount token={token} email={invitation.email} />
                  ) : actor && actor.email.toLowerCase() === invitation.email ? (
                    <div className="space-y-3">
                      <p className="text-sm text-muted-foreground">
                        Signed in as <span className="font-medium text-foreground">{invitation.email}</span>.
                      </p>
                      <AcceptAsSignedIn token={token} />
                    </div>
                  ) : (
                    <div className="space-y-3 text-sm">
                      <p>
                        <span className="font-medium">{invitation.email}</span> already has an account
                        here. Sign in as that account to accept.
                      </p>
                      {actor && (
                        <p className="text-muted-foreground">
                          You are signed in as {actor.email}. Sign out first.
                        </p>
                      )}
                      <Link
                        href={`/sign-in?next=${encodeURIComponent(`/invite/${token}`)}`}
                        className="font-medium text-primary hover:underline underline-offset-4"
                      >
                        Sign in to accept
                      </Link>
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          ) : (
            <Card>
              <CardContent className="space-y-2 p-6">
                <h1 className="font-medium">
                  {invitation.status === "accepted"
                    ? "This invitation has already been used."
                    : invitation.status === "expired"
                      ? "This invitation has expired."
                      : "This invitation link is not valid."}
                </h1>
                <p className="text-sm text-muted-foreground">
                  Ask the person who invited you to send a new invitation.
                </p>
                <Link href="/sign-in" className="text-sm font-medium text-primary hover:underline underline-offset-4">
                  Go to sign in
                </Link>
              </CardContent>
            </Card>
          )}
        </div>
      </main>
    </div>
  );
}
