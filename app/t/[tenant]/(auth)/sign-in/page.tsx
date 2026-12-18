import type { Metadata } from "next";
import { SignInForm } from "@/components/auth/sign-in-form";
import { redirectIfSignedIn } from "@/lib/data/dal/session";
import { getTenant } from "@/lib/data/dal/tenant";
import { safeRedirectPath } from "@/lib/safe-redirect";

export const metadata: Metadata = {
  title: "Sign in · Handly",
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; handoff?: string }>;
}) {
  // Read the post-sign-in destination on the server: `proxy.ts` sets `next`
  // when it bounces an unauthenticated visit. Keeping this out of the client
  // avoids a useSearchParams() prerender bailout.
  await redirectIfSignedIn();
  // The tenant layout has already handled missing and suspended workspaces;
  // getTenant() rather than requireTenant() so this page does not throw too.
  const [{ next, handoff }, tenant] = await Promise.all([searchParams, getTenant()]);
  const safeNext = safeRedirectPath(next);
  // Set by the handoff endpoint when a sign-up or invitation link was stale.
  const notice =
    handoff === "expired"
      ? "That sign-in link has expired or was already used. Sign in with your email and password."
      : undefined;

  return <SignInForm next={safeNext} workspace={tenant?.name ?? ""} notice={notice} />;
}
