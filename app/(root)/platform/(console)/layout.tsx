import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { LogOut } from "lucide-react";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { platformSignOut } from "@/lib/data/actions/platform";
import { countUnhandledMessages, requirePlatformAdminPage } from "@/lib/data/dal/platform";

export const metadata: Metadata = {
  title: "Platform · Handly",
  robots: { index: false },
};

/**
 * The super-admin console (docs/multi-tenancy.md §10): root domain only,
 * platform staff only. Organisations, the marketing site's contact messages
 * and the audit log. No workspace's tickets are reachable from here.
 */
export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  await connection();
  const actor = await requirePlatformAdminPage();
  const unhandled = await countUnhandledMessages();

  const nav = [
    { href: "/platform", label: "Organisations" },
    { href: "/platform/messages", label: "Messages", count: unhandled },
    { href: "/platform/audit", label: "Audit log" },
  ];

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4 md:px-6">
          <span className="flex items-center gap-2">
            <Logo href="/platform" />
            <span className="rounded bg-primary-subtle px-1.5 py-0.5 text-[11px] font-medium text-primary">
              Platform
            </span>
          </span>
          <nav aria-label="Platform" className="flex items-center gap-1">
            {nav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="flex items-center gap-1.5 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-surface-muted hover:text-foreground"
              >
                {item.label}
                {item.count ? (
                  <span className="rounded-full bg-danger-subtle px-1.5 font-mono text-[11px] text-danger">
                    {item.count}
                  </span>
                ) : null}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-sm text-muted-foreground sm:inline">{actor.name}</span>
            <ThemeToggle />
            <form action={platformSignOut}>
              <button
                type="submit"
                aria-label="Sign out"
                title="Sign out"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-muted hover:text-foreground"
              >
                <LogOut className="h-4 w-4" aria-hidden />
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 md:px-6">{children}</main>
    </div>
  );
}
