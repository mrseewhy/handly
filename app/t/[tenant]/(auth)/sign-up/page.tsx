import type { Metadata } from "next";
import { SignUpForm } from "@/components/auth/sign-up-form";
import { redirectIfSignedIn } from "@/lib/data/dal/session";
import { getTenant } from "@/lib/data/dal/tenant";
import { getRootDomain, rootOrigin } from "@/lib/tenant-host";
import { turnstileSiteKey } from "@/lib/turnstile/server";

export const metadata: Metadata = {
  title: "Create account · Handly",
};

export default async function SignUpPage() {
  await redirectIfSignedIn();
  // See the sign-in page: the layout has already checked the workspace.
  const tenant = await getTenant();
  return (
    <SignUpForm
      workspace={tenant?.name ?? ""}
      siteOrigin={rootOrigin(getRootDomain())}
      turnstileSiteKey={turnstileSiteKey()}
    />
  );
}
