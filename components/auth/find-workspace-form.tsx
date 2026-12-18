"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FieldError, Label } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import { findWorkspaceAction, type FindWorkspaceState } from "@/lib/data/actions/workspace";

const initialState: FindWorkspaceState = { error: null, value: "" };

/** Root-domain sign-in: asks for the workspace subdomain, then redirects there. */
export function FindWorkspaceForm({ rootDomain }: { rootDomain: string }) {
  const [state, formAction, pending] = useActionState(findWorkspaceAction, initialState);

  return (
    <Card>
      <CardContent className="p-6">
        <form action={formAction} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="workspace">Workspace</Label>
            <div
              className={cn(
                "flex h-9 items-stretch overflow-hidden rounded-md border bg-surface",
                "focus-within:border-primary focus-within:ring-2 focus-within:ring-ring",
                state.error ? "border-danger" : "border-border-strong",
              )}
            >
              <input
                id="workspace"
                name="workspace"
                type="text"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="acme"
                defaultValue={state.value}
                key={state.value}
                disabled={pending}
                aria-invalid={state.error ? true : undefined}
                aria-describedby={state.error ? "workspace-error" : undefined}
                className="min-w-0 flex-1 bg-transparent px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              <span className="flex items-center border-l border-border bg-surface-muted px-3 text-sm text-muted-foreground">
                .{rootDomain}
              </span>
            </div>
            {state.error && (
              <FieldError id="workspace-error" className="mt-1">
                {state.error}
              </FieldError>
            )}
          </div>

          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? "Finding…" : "Continue"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
