"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  History,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  ScrollText,
  UsersRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { ComponentErrorBoundary } from "@/components/error-boundary";
import { ThemeToggle } from "@/components/theme-toggle";
import { Avatar } from "@/components/ui/avatar";
import { LogoMark } from "@/components/ui/logo";
import { platformSignOut } from "@/lib/data/actions/platform";
import { cn } from "@/lib/cn";
import {
  PLATFORM_ACTIVITY,
  PLATFORM_HOME,
  PLATFORM_MESSAGES,
  PLATFORM_MY_ACTIVITY,
  PLATFORM_ORGANIZATIONS,
  PLATFORM_STAFF,
} from "@/lib/platform-paths";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  count?: number;
}

export interface PlatformShellUser {
  name: string;
  initials: string;
  roleLabel: string;
  managesStaff: boolean;
}

function navItems(user: PlatformShellUser, unhandledMessages: number): NavItem[] {
  return [
    { href: PLATFORM_HOME, label: "Overview", icon: LayoutDashboard },
    { href: PLATFORM_ORGANIZATIONS, label: "Organisations", icon: Building2 },
    { href: PLATFORM_MESSAGES, label: "Messages", icon: Inbox, count: unhandledMessages },
    // Admins manage staff and see everyone's activity; managers see neither page.
    ...(user.managesStaff
      ? [
          { href: PLATFORM_STAFF, label: "Staff", icon: UsersRound },
          { href: PLATFORM_ACTIVITY, label: "Platform activity", icon: ScrollText },
        ]
      : []),
    { href: PLATFORM_MY_ACTIVITY, label: "My activity", icon: History },
  ];
}

function ConsoleBrand() {
  return (
    <Link href={PLATFORM_HOME} className="flex items-center gap-2 rounded-md text-foreground">
      <LogoMark />
      <span className="leading-tight">
        <span className="block text-[17px] font-extrabold tracking-tight [font-stretch:112%]">Handly</span>
        <span className="block text-xs text-muted-foreground">Platform console</span>
      </span>
    </Link>
  );
}

function SidebarNav({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Platform" className="flex-1 space-y-0.5 overflow-y-auto p-3">
      {items.map((item) => {
        const active =
          item.href === PLATFORM_HOME
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-9 items-center gap-3 rounded-md px-3 text-sm text-muted-foreground transition-colors hover:bg-surface-muted hover:text-foreground",
              active && "bg-primary-subtle font-medium text-primary",
            )}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden />
            <span className="truncate">{item.label}</span>
            {item.count ? (
              <span className="ml-auto rounded-full bg-danger-subtle px-2 py-0.5 font-mono text-xs font-semibold text-danger">
                {item.count}
                <span className="sr-only"> unhandled</span>
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

function UserCard({ user }: { user: PlatformShellUser }) {
  return (
    <div className="border-t border-border p-3">
      <div className="flex items-center gap-3 rounded-md px-1 py-1.5">
        <Avatar initials={user.initials} size="md" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-foreground">{user.name}</p>
          <p className="truncate text-xs text-muted-foreground">{user.roleLabel}</p>
        </div>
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
  );
}

/** The platform console's frame: sidebar on desktop, a slide-over on small screens. */
export function PlatformShell({
  user,
  unhandledMessages,
  children,
}: {
  user: PlatformShellUser;
  unhandledMessages: number;
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  const items = navItems(user, unhandledMessages);

  useEffect(() => {
    if (!mobileOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMobileOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    drawerRef.current?.querySelector<HTMLElement>("a, button")?.focus();
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [mobileOpen]);

  return (
    <div className="min-h-dvh bg-background">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-border bg-surface lg:flex">
        <div className="flex h-16 items-center border-b border-border px-4">
          <ConsoleBrand />
        </div>
        <SidebarNav items={items} />
        <UserCard user={user} />
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} aria-hidden />
          <div
            ref={drawerRef}
            className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-surface shadow-lg"
          >
            <div className="flex h-16 items-center justify-between border-b border-border px-4">
              <ConsoleBrand />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation"
                className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-muted hover:text-foreground"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <SidebarNav items={items} onNavigate={() => setMobileOpen(false)} />
            <UserCard user={user} />
          </div>
        </div>
      )}

      <div className="flex min-h-dvh flex-col lg:pl-60">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-border bg-surface px-4 md:px-6">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-muted hover:text-foreground lg:hidden"
          >
            <Menu className="h-4 w-4" aria-hidden />
          </button>
          <span className="text-sm text-muted-foreground lg:hidden">Platform console</span>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
          </div>
        </header>

        <main className="flex-1 px-4 py-6 md:px-6 lg:px-8">
          <ComponentErrorBoundary>
            <div className="mx-auto w-full max-w-6xl">{children}</div>
          </ComponentErrorBoundary>
        </main>
      </div>
    </div>
  );
}
