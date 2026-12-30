"use client";

import { useEffect, type ReactNode } from "react";
import { StatusMessage, StatusPage } from "@/components/layout/status-page";
import { Button } from "@/components/ui/button";

/**
 * Shared by every error.tsx. Shows a reference (Next's digest, also in the
 * server log), never the error's own message.
 */
export function ErrorMessage({
  error,
  retry,
  home,
  fullPage = false,
}: {
  error: unknown;
  retry: () => void;
  /** Where else to go from here. */
  home: ReactNode;
  fullPage?: boolean;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
  const Page = fullPage ? StatusPage : StatusMessage;
  return (
    <Page
      title="This page didn't load"
      detail={`Something went wrong on our side. Try again in a moment.${digest ? ` If it keeps happening, tell support this reference: ${digest}.` : ""}`}
      actions={
        <>
          <Button onClick={() => retry()}>Try again</Button>
          {home}
        </>
      }
    />
  );
}
