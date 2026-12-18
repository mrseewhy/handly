import type { Metadata } from "next";
import { connection } from "next/server";
import { FindWorkspaceForm } from "@/components/auth/find-workspace-form";
import { getRootDomain } from "@/lib/tenant-host";

export const metadata: Metadata = {
  title: "Sign in · Handly",
};

/**
 * Sign-in on the root domain. Accounts belong to one workspace and sign in on
 * its subdomain, so this page only finds the workspace and sends you there.
 */
export default async function FindWorkspacePage() {
  // ROOT_DOMAIN is read at request time, not baked in at build.
  await connection();

  return (
    <section className="flex justify-center px-4 py-16 md:py-24">
      <div className="w-full max-w-sm">
        <div className="mb-8">
          <h1 className="font-heading text-4xl text-foreground">Sign in to your workspace</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
            Each workspace signs in at its own address. Enter yours and we&apos;ll take you there.
          </p>
        </div>
        <FindWorkspaceForm rootDomain={getRootDomain()} />
      </div>
    </section>
  );
}
