"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FieldError, Input, Label, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import {
  inviteStaff,
  resendStaffInvitation,
  restoreStaff,
  setStaffRole,
  suspendStaff,
} from "@/lib/data/actions/platform";
import type { PlatformStaffMember } from "@/lib/data/dal/platform";
import { PLATFORM_ADMIN_ROLE, PLATFORM_MANAGER_ROLE } from "@/lib/roles";

const ROLE_OPTIONS = [
  { value: PLATFORM_MANAGER_ROLE, label: "Manager" },
  { value: PLATFORM_ADMIN_ROLE, label: "Admin" },
];

/** Adds a platform admin or manager; they get an email to choose a password. */
export function InviteStaffForm() {
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<string>(PLATFORM_MANAGER_ROLE);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <Card className="h-fit">
      <CardHeader>
        <CardTitle>Invite staff</CardTitle>
        <CardDescription>They get an email with a link to choose their password.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            startTransition(async () => {
              const result = await inviteStaff({ name, email, role });
              if (!result.ok) {
                setError(result.error);
                return;
              }
              toast({ tone: "success", title: "Invitation sent", description: `${name.trim()} will get an email at ${email.trim()}.` });
              setName("");
              setEmail("");
              setRole(PLATFORM_MANAGER_ROLE);
            });
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="staff-name">Name</Label>
            <Input id="staff-name" value={name} onChange={(e) => setName(e.target.value)} disabled={pending} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="staff-email">Email</Label>
            <Input
              id="staff-email"
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={pending}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="staff-role">Role</Label>
            <Select id="staff-role" value={role} onChange={(e) => setRole(e.target.value)} disabled={pending}>
              {ROLE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
            <p className="text-[13px] text-muted-foreground">
              Managers run organisations and messages. Admins can also manage staff.
            </p>
          </div>
          {error && <FieldError role="alert">{error}</FieldError>}
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? "Sending…" : "Send invitation"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

/** Role, suspension and invitation controls for one staff member. Hidden on your own row. */
export function StaffRowActions({ member }: { member: PlatformStaffMember }) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [confirmSuspend, setConfirmSuspend] = useState(false);

  function run(action: () => Promise<{ ok: boolean; error?: string }>, success: string) {
    startTransition(async () => {
      const result = await action();
      if (result.ok) toast({ tone: "success", title: success });
      else toast({ tone: "error", title: "Couldn't update staff", description: result.error });
    });
  }

  if (member.isYou) return <span className="text-[13px] text-muted-foreground">You</span>;

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {!member.suspended && (
        <Select
          aria-label={`Role for ${member.name}`}
          value={member.role}
          disabled={pending}
          onChange={(e) =>
            run(() => setStaffRole(member.id, e.target.value), `${member.name} is now ${e.target.value === PLATFORM_ADMIN_ROLE ? "an admin" : "a manager"}`)
          }
          className="h-8 w-auto"
        >
          {ROLE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      )}
      {!member.hasPassword && !member.suspended && (
        <Button
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() => run(() => resendStaffInvitation(member.id), `New link sent to ${member.email}`)}
        >
          Resend invitation
        </Button>
      )}
      {member.suspended ? (
        <Button variant="secondary" size="sm" disabled={pending} onClick={() => run(() => restoreStaff(member.id), `${member.name} restored`)}>
          Restore
        </Button>
      ) : (
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => setConfirmSuspend(true)} className="text-danger hover:text-danger">
          Suspend
        </Button>
      )}
      <ConfirmDialog
        open={confirmSuspend}
        onOpenChange={setConfirmSuspend}
        title={`Suspend ${member.name}?`}
        description="They're signed out of the console straight away and can't sign in until an admin restores the account."
        actionLabel="Suspend account"
        onConfirm={() => {
          setConfirmSuspend(false);
          run(() => suspendStaff(member.id), `${member.name} suspended`);
        }}
      />
    </div>
  );
}
