"use client";

import { ErrorMessage } from "@/components/layout/error-message";
import { ButtonLink } from "@/components/ui/button";

export default function PlatformError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <ErrorMessage
      error={error}
      retry={retry}
      home={
        <ButtonLink href="/admin/platform" variant="secondary">
          Go to the overview
        </ButtonLink>
      }
    />
  );
}
