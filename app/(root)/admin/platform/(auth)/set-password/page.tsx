import type { Metadata } from "next";
import { PlatformSetPasswordForm } from "@/components/platform/platform-password-forms";

export const metadata: Metadata = {
  title: "Choose a password · Handly platform",
};

/**
 * Where invitation and reset links land. Reset emails go through Better Auth's
 * `/api/auth/reset-password/<token>`, which redirects here with `?token=`
 * (or `?error=INVALID_TOKEN` when the link expired). Invitations link here
 * directly with `?welcome=1`.
 */
export default async function PlatformSetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; error?: string; welcome?: string }>;
}) {
  const { token, error, welcome } = await searchParams;
  const isWelcome = welcome === "1";

  return (
    <>
      <div className="space-y-1.5">
        <h1 className="app-title text-3xl">{isWelcome ? "Welcome to the console" : "Choose a new password"}</h1>
        <p className="text-sm text-muted-foreground">
          {isWelcome
            ? "Choose a password for your platform account. Use at least 12 characters."
            : "Use at least 12 characters."}
        </p>
      </div>
      <PlatformSetPasswordForm token={token?.trim() ?? ""} expired={error === "INVALID_TOKEN"} />
    </>
  );
}
