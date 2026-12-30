"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BadgeCheck,
  Bell,
  Globe,
  History,
  LifeBuoy,
  LogOut,
  MessageSquareText,
  ScrollText,
  Settings,
  Sparkles,
  Ticket as TicketIcon,
  X,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { signOutAction } from "@/lib/data/actions/auth";
import type { SessionUser } from "@/lib/view-types";
import { Avatar } from "@/components/ui/avatar";
import { Logo } from "@/components/ui/logo";
import type { ShellArea } from "@/lib/view-types";
import { canManagePeople, roleLabel } from "@/lib/roles";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  count?: number;
  countTone?: "default" | "danger";
}

interface NavSection {
  title: string;
  items: NavItem[];
}

function useNavSections(
  role: ShellArea,
  unansweredCount: number,
  managesPeople: boolean,
): NavSection[] {
  const user: NavSection[] = [
    {
      title: "Support",
      items: [
        { href: "/dashboard/tickets", label: "My tickets", icon: TicketIcon },
        { href: "/dashboard/tickets/answered", label: "Answered", icon: MessageSquareText },
        { href: "/dashboard/activity", label: "My activity", icon: History },
        { href: "/dashboard/notifications", label: "Notifications", icon: Bell },
      ],
    },
    {
      title: "Account",
      items: [{ href: "/dashboard/settings", label: "Profile & settings", icon: Settings }],
    },
  ];

  const admin: NavSection[] = [
    {
      title: "Overview",
      items: [{ href: "/admin", label: "Dashboard", icon: BadgeCheck }],
    },
    {
      title: "Queues",
      items: [
        { href: "/admin/tickets/unanswered", label: "Unanswered", icon: MessageSquareText, count: unansweredCount, countTone: "danger" },
        { href: "/admin/tickets/answered", label: "Answered", icon: TicketIcon },
        { href: "/admin/tickets", label: "All tickets", icon: TicketIcon },
      ],
    },
    {
      title: "Manage",
      items: [
        // Owners and admins manage people; agents work the queue.
        ...(managesPeople
          ? [
              { href: "/admin/admins", label: "Team", icon: LifeBuoy },
              { href: "/admin/users", label: "Users", icon: Settings },
              { href: "/admin/domain", label: "Custom domain", icon: Globe },
              { href: "/admin/ai", label: "AI", icon: Sparkles },
              // Everyone's activity: owners and admins only.
              { href: "/admin/activity", label: "Workspace activity", icon: ScrollText },
            ]
          : []),
      ],
    },
    {
      title: "Account",
      items: [
        { href: "/admin/my-activity", label: "My activity", icon: History },
        { href: "/admin/notifications", label: "Notifications", icon: Bell },
        { href: "/admin/profile", label: "Profile & settings", icon: Settings },
      ],
    },
  ];

  // A section with nothing in it for this role (Manage, for agents) is left out.
  return (role === "admin" ? admin : user).filter((section) => section.items.length > 0);
}

/**
 * The one nav item for the current page: the longest href that matches it,
 * so /admin/tickets/unanswered lights up "Unanswered" and not "All tickets"
 * too. Dashboard roots only match exactly.
 */
function activeHref(pathname: string, items: NavItem[]): string | null {
  let best: string | null = null;
  for (const { href } of items) {
    const exactOnly = href === "/admin" || href === "/dashboard/tickets";
    const matches = exactOnly ? pathname === href : pathname === href || pathname.startsWith(href + "/");
    if (matches && (!best || href.length > best.length)) best = href;
  }
  return best;
}

function NavLink({ item, active, onNavigate }: { item: NavItem; active: boolean; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <Link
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
      {/* Only a count worth looking at: an empty queue shows no badge. */}
      {item.count !== undefined && item.count > 0 && (
        <span
          className={cn(
            "ml-auto rounded-full px-2 py-0.5 font-mono text-xs font-semibold",
            item.countTone === "danger"
              ? "bg-danger-subtle text-danger"
              : "bg-surface-muted text-muted-foreground",
          )}
        >
          {item.count}
        </span>
      )}
    </Link>
  );
}

function SidebarNav({
  role,
  unansweredCount,
  managesPeople,
  onNavigate,
}: {
  role: ShellArea;
  unansweredCount: number;
  managesPeople: boolean;
  onNavigate?: () => void;
}) {
  const sections = useNavSections(role, unansweredCount, managesPeople);
  const pathname = usePathname();
  const current = activeHref(pathname, sections.flatMap((section) => section.items));
  return (
    <nav aria-label="Primary" className="flex-1 space-y-6 overflow-y-auto p-3">
      {sections.map((section) => (
        <div key={section.title}>
          <p className="px-3 pb-1.5 text-[13px] font-semibold text-subtle-foreground">
            {section.title}
          </p>
          <div className="space-y-0.5">
            {section.items.map((item) => (
              <NavLink key={item.href} item={item} active={item.href === current} onNavigate={onNavigate} />
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}

function UserCard({ person }: { person: SessionUser }) {
  const router = useRouter();
  return (
    <div className="border-t border-border p-3">
      <div className="flex items-center gap-3 rounded-md px-1 py-1.5">
        <Avatar initials={person.initials} size="md" customer={person.role === "customer"} online />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-foreground">{person.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {person.role === "customer" ? person.email : roleLabel(person.role)}
          </p>
        </div>
        {/* Navigate in the browser after signing out: a browser request goes
            through proxy.ts, so the workspace's sign-in page renders (a
            server-action redirect would render the root's). refresh() drops
            server data cached for the old session. */}
        <form
          action={async () => {
            await signOutAction();
            router.replace("/sign-in");
            router.refresh();
          }}
        >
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

export function DashboardSidebar({
  role,
  user,
  unansweredCount,
  mobileOpen,
  onCloseMobile,
}: {
  role: ShellArea;
  user: SessionUser;
  unansweredCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  const person = user;
  const homeHref = role === "admin" ? "/admin" : "/dashboard";

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-border bg-surface lg:flex">
        <div className="flex h-14 items-center border-b border-border px-4">
          <Logo href={homeHref} />
        </div>
        <SidebarNav role={role} unansweredCount={unansweredCount} managesPeople={canManagePeople(person.role)} />
        <UserCard person={person} />
      </aside>

      {/* Mobile slide-over */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" aria-modal="true" aria-label="Navigation">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={onCloseMobile}
            aria-hidden
          />
          <aside
            ref={(node) => {
              // Keep BackCompat behavior without a direct effect here.
              void node;
            }}
            className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-surface shadow-lg"
          >
            <div className="flex h-14 items-center justify-between border-b border-border px-4">
              <Logo href={homeHref} />
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation"
                className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-muted hover:text-foreground"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <SidebarNav role={role} unansweredCount={unansweredCount} managesPeople={canManagePeople(person.role)} onNavigate={onCloseMobile} />
            <UserCard person={person} />
          </aside>
        </div>
      )}
    </>
  );
}
