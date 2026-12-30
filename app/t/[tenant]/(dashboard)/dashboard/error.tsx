"use client";

import { ErrorMessage } from "@/components/layout/error-message";
import { ButtonLink } from "@/components/ui/button";

export default function DashboardError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <ErrorMessage
      error={error}
      retry={retry}
      home={
        <ButtonLink href="/dashboard" variant="secondary">
          Go to the dashboard
        </ButtonLink>
      }
    />
  );
}
