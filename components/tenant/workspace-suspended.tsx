import { PauseCircle } from "lucide-react";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/theme-toggle";

/** Shown on every page of a suspended organisation's subdomain. */
export function WorkspaceSuspended({ name }: { name: string }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 items-center justify-between border-b border-border bg-surface px-4 md:px-6">
        <Logo />
        <ThemeToggle />
      </header>
      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="max-w-md text-center">
          <PauseCircle className="mx-auto h-10 w-10 text-muted-foreground" aria-hidden />
          <h1 className="mt-4 text-2xl font-semibold tracking-tight">
            This workspace is suspended
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {name}&apos;s Handly workspace is not available right now. If you work at {name},
            contact your workspace owner.
          </p>
        </div>
      </main>
    </div>
  );
}
