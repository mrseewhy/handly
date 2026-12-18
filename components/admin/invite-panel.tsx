"use client";

import { useState, useTransition } from "react";
import { Check, Copy, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FieldError, Input, Label, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { createInvitation, revokeInvitation } from "@/lib/data/actions/invitations";
import type { InvitationView } from "@/lib/data/dal/invitations";
import { formatDate } from "@/lib/format";
import { roleLabel } from "@/lib/roles";

/**
 * Invite a teammate by email, and the list of open invitations.
 *
 * No email provider yet: the link is shown here once (only its hash is
 * stored) for the inviter to pass on, and also written to the server log.
 */
export function InvitePanel({ invitations }: { invitations: InvitationView[] }) {
  const { toast } = useToast();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"agent" | "admin">("agent");
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ link: string; email: string; emailed: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  function invite(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await createInvitation({ email, role });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setCreated(result.data);
      setCopied(false);
      setEmail("");
    });
  }

  async function copy() {
    if (!created) return;
    await navigator.clipboard.writeText(created.link);
    setCopied(true);
  }

  function revoke(id: string, address: string) {
    startTransition(async () => {
      const result = await revokeInvitation(id);
      toast(
        result.ok
          ? { tone: "success", title: "Invitation revoked", description: `${address} can no longer use the link.` }
          : { tone: "error", title: "Could not revoke", description: result.error },
      );
    });
  }

  return (
    <Card>
      <CardContent className="space-y-5 p-6">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary-subtle text-primary">
            <UserPlus className="h-4 w-4" aria-hidden />
          </span>
          <div>
            <h2 className="text-sm font-medium">Invite a teammate</h2>
            <p className="text-[13px] text-muted-foreground">
              We email the invitation, and show you the link once as well. Links work for 7 days.
            </p>
          </div>
        </div>

        <form method="post" onSubmit={invite} className="grid gap-3 sm:grid-cols-[1fr_9rem_auto] sm:items-end" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="invite-email">Email</Label>
            <Input
              id="invite-email"
              type="email"
              inputMode="email"
              placeholder="teammate@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={pending}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="invite-role">Role</Label>
            <Select
              id="invite-role"
              value={role}
              onChange={(e) => setRole(e.target.value as "agent" | "admin")}
              disabled={pending}
            >
              <option value="agent">Agent</option>
              <option value="admin">Admin</option>
            </Select>
          </div>
          <Button type="submit" disabled={pending || !email.trim()}>
            {pending ? "Inviting…" : "Create invitation"}
          </Button>
        </form>
        {error && <FieldError>{error}</FieldError>}

        {created && (
          <div className="space-y-2 rounded-md border border-border bg-surface-muted p-3" role="status">
            <p className="text-sm">
              {created.emailed ? "Invitation emailed to " : "Invitation created for "}
              <span className="font-medium">{created.email}</span>.{" "}
              {created.emailed
                ? "You can also copy the link (shown once):"
                : "Email is not set up, so copy this link and send it yourself (shown once):"}
            </p>
            <div className="flex gap-2">
              <Input readOnly value={created.link} aria-label="Invitation link" className="font-mono text-xs" />
              <Button type="button" variant="secondary" onClick={copy}>
                {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </div>
        )}

        {invitations.length > 0 && (
          <div>
            <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Open invitations
            </h3>
            <ul className="divide-y divide-border rounded-md border border-border">
              {invitations.map((invitation) => (
                <li key={invitation.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">{invitation.email}</span>
                  <span className="text-[13px] text-muted-foreground">{roleLabel(invitation.role)}</span>
                  <span className="hidden text-[13px] text-muted-foreground sm:inline">
                    expires {formatDate(invitation.expiresAt)}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-danger hover:bg-danger-subtle hover:text-danger"
                    onClick={() => revoke(invitation.id, invitation.email)}
                    disabled={pending}
                    aria-label={`Revoke the invitation for ${invitation.email}`}
                  >
                    Revoke
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
