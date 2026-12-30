import type { ReactNode } from "react";
import { Logo } from "@/components/ui/logo";

/** The message on not-found and error pages, inside whichever layout is around it. */
export function StatusMessage({
  title,
  detail,
  actions,
}: {
  title: string;
  detail: string;
  actions: ReactNode;
}) {
  return (
    <div className="mx-auto flex min-h-[50vh] max-w-md flex-col items-center justify-center px-4 py-10 text-center">
      <h1 className="app-title text-3xl text-foreground">{title}</h1>
      <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">{detail}</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">{actions}</div>
    </div>
  );
}

/** The same message as a page of its own, for addresses outside every layout. */
export function StatusPage(props: Parameters<typeof StatusMessage>[0]) {
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="flex h-14 items-center border-b border-border bg-surface px-4 md:px-6">
        <Logo />
      </header>
      <main className="flex-1">
        <StatusMessage {...props} />
      </main>
    </div>
  );
}
