"use client";

import { ErrorMessage } from "@/components/layout/error-message";
import { ButtonLink } from "@/components/ui/button";

export default function AdminError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <ErrorMessage
      error={error}
      retry={retry}
      home={
        <ButtonLink href="/admin" variant="secondary">
          Go to the dashboard
        </ButtonLink>
      }
    />
  );
}
