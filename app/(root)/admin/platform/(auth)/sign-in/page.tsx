import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { PlatformSignInForm } from "@/components/platform/platform-sign-in-form";
import { getPlatformActor } from "@/lib/data/dal/platform";
import { isPlatformPath, PLATFORM_HOME } from "@/lib/platform-paths";
import { safeRedirectPath } from "@/lib/safe-redirect";

export const metadata: Metadata = {
  title: "Platform sign-in · Handly",
};

/** Sign-in for the platform console. Not linked from the marketing site. */
export default async function PlatformSignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; password?: string }>;
}) {
  await connection();
  const { next, password } = await searchParams;
  const requested = safeRedirectPath(next);
  const destination = requested && isPlatformPath(requested) ? requested : PLATFORM_HOME;

  if (await getPlatformActor()) redirect(destination);

  return (
    <>
      <div className="space-y-1.5">
        <h1 className="app-title text-3xl">Platform console</h1>
        <p className="text-sm text-muted-foreground">
          For Handly staff. Members of a company sign in on their own workspace.
        </p>
      </div>
      {password === "set" && (
        <p role="status" className="rounded-md bg-success-subtle px-3 py-2 text-sm text-success">
          Password saved. Sign in with your new password.
        </p>
      )}
      <PlatformSignInForm next={destination} />
    </>
  );
}
