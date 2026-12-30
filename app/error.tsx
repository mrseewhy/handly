"use client";

import { ErrorMessage } from "@/components/layout/error-message";
import { ButtonLink } from "@/components/ui/button";

export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <ErrorMessage
      error={error}
      retry={retry}
      fullPage
      home={
        <ButtonLink href="/" variant="secondary">
          Go to the home page
        </ButtonLink>
      }
    />
  );
}
