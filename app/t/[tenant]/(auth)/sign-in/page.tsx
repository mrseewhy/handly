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
  searchParams: Promise<{ next?: string }>;
}) {
  // Read the post-sign-in destination on the server: `proxy.ts` sets `next`
  // when it bounces an unauthenticated visit. Keeping this out of the client
  // avoids a useSearchParams() prerender bailout.
  await redirectIfSignedIn();
  // The tenant layout has already handled missing and suspended workspaces;
  // getTenant() rather than requireTenant() so this page does not throw too.
  const [{ next }, tenant] = await Promise.all([searchParams, getTenant()]);
  const safeNext = safeRedirectPath(next);

  return <SignInForm next={safeNext} workspace={tenant?.name ?? ""} />;
}
