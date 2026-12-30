"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FieldError, FieldHint, Input, Label } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import {
  deleteOrganization,
  restoreOrganization,
  suspendOrganization,
} from "@/lib/data/actions/platform";

interface Props {
  organization: { id: string; slug: string; name: string; status: "active" | "suspended" };
  /** Admins only (lib/roles.ts); the server action checks again. */
  canDelete: boolean;
}

/** Suspend / restore, and (once suspended) permanent deletion. */
export function OrganizationActions({ organization, canDelete }: Props) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [reason, setReason] = useState("");
  const [typedSlug, setTypedSlug] = useState("");
  const [error, setError] = useState<string | null>(null);

  function suspend(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await suspendOrganization(organization.id, reason);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setReason("");
      toast({
        tone: "success",
        title: "Organisation suspended",
        description: `${organization.name} is locked and every session has ended.`,
      });
    });
  }

  function restore() {
    setError(null);
    startTransition(async () => {
      const result = await restoreOrganization(organization.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast({ tone: "success", title: "Organisation restored", description: `${organization.name} is active again.` });
    });
  }

  function remove(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      // Redirects to the organisations list on success.
      const result = await deleteOrganization(organization.id, typedSlug);
      if (result && !result.ok) setError(result.error);
    });
  }

  return (
    <div className="space-y-4">
      {error && <FieldError role="alert">{error}</FieldError>}

      {organization.status === "active" ? (
        <Card>
          <CardContent className="space-y-3 p-6">
            <h2 className="text-sm font-medium">Suspend organisation</h2>
            <p className="text-[13px] text-muted-foreground">
              Locks the workspace: its subdomain shows a &quot;suspended&quot; page, nobody can sign in, and every
              live session ends. Nothing is deleted, and it can be restored.
            </p>
            <form method="post" onSubmit={suspend} className="flex flex-col gap-3 sm:flex-row sm:items-end" noValidate>
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="suspend-reason">Reason</Label>
                <Input
                  id="suspend-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Unpaid invoice, abuse report #123"
                  disabled={pending}
                />
              </div>
              <Button type="submit" variant="danger" disabled={pending || reason.trim().length < 3}>
                {pending ? "Suspending…" : "Suspend"}
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardContent className="flex flex-col gap-3 p-6 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-medium">Restore organisation</h2>
                <p className="text-[13px] text-muted-foreground">Members can sign in again. Their data is untouched.</p>
              </div>
              <Button onClick={restore} disabled={pending}>
                {pending ? "Restoring…" : "Restore"}
              </Button>
            </CardContent>
          </Card>

          {canDelete && <Card className="border-danger">
            <CardContent className="space-y-3 p-6">
              <h2 className="text-sm font-medium text-danger">Delete organisation</h2>
              <p className="text-[13px] text-muted-foreground">
                Permanently deletes every ticket, reply, file and account in this workspace. This cannot be undone.
                The subdomain stays unavailable to new sign-ups for 30 days.
              </p>
              <form method="post" onSubmit={remove} className="space-y-3" noValidate>
                <div className="space-y-1.5">
                  <Label htmlFor="confirm-slug">
                    Type <span className="font-mono">{organization.slug}</span> to confirm
                  </Label>
                  <Input
                    id="confirm-slug"
                    value={typedSlug}
                    onChange={(e) => setTypedSlug(e.target.value)}
                    autoComplete="off"
                    disabled={pending}
                  />
                  <FieldHint>Only a suspended organisation can be deleted.</FieldHint>
                </div>
                <Button
                  type="submit"
                  variant="danger"
                  disabled={pending || typedSlug.trim().toLowerCase() !== organization.slug}
                >
                  {pending ? "Deleting…" : "Delete permanently"}
                </Button>
              </form>
            </CardContent>
          </Card>}
        </>
      )}
    </div>
  );
}
