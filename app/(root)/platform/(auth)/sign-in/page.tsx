import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ShieldCheck } from "lucide-react";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { PlatformSignInForm } from "@/components/platform/platform-sign-in-form";
import { getPlatformActor } from "@/lib/data/dal/platform";
import { safeRedirectPath } from "@/lib/safe-redirect";

export const metadata: Metadata = {
  title: "Platform sign-in · Handly",
  robots: { index: false },
};

/** Sign-in for the super-admin console. Not linked from the marketing site. */
export default async function PlatformSignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  await connection();
  const { next } = await searchParams;
  const destination = safeRedirectPath(next)?.startsWith("/platform") ? safeRedirectPath(next)! : "/platform";

  if (await getPlatformActor()) redirect(destination);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 items-center justify-between border-b border-border bg-surface px-4 md:px-6">
        <Logo />
        <ThemeToggle />
      </header>
      <main className="flex flex-1 items-start justify-center px-4 py-16">
        <div className="w-full max-w-sm space-y-6">
          <div className="space-y-1 text-center">
            <ShieldCheck className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden />
            <h1 className="text-2xl font-semibold tracking-tight">Handly platform</h1>
            <p className="text-sm text-muted-foreground">For Handly staff. Workspace members sign in on their workspace.</p>
          </div>
          <PlatformSignInForm next={destination} />
        </div>
      </main>
    </div>
  );
}
