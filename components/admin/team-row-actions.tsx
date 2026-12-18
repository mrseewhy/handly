"use client";

import { useState, useTransition } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, DangerSummary } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import type { Person } from "@/lib/view-types";
import { removeFromTeam, setStaffRole } from "@/lib/data/actions/tickets";

/**
 * Role switch (admin ↔ agent) and removal for one teammate.
 *
 * Rendered only for rows the viewer may change: never the owner, never the
 * viewer themselves. The server actions enforce the same rules.
 */
export function TeamRowActions({ member }: { member: Person }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const nextRole = member.role === "admin" ? "agent" : "admin";

  function changeRole() {
    startTransition(async () => {
      const result = await setStaffRole(member.id, nextRole);
      if (!result.ok) {
        toast({ tone: "error", title: "Could not change role", description: result.error });
        return;
      }
      toast({
        tone: "success",
        title: "Role changed",
        description: `${member.name} is now ${nextRole === "admin" ? "an admin" : "an agent"}.`,
      });
    });
  }

  function remove() {
    startTransition(async () => {
      const result = await removeFromTeam(member.id);
      setOpen(false);
      if (!result.ok) {
        toast({ tone: "error", title: "Could not remove teammate", description: result.error });
        return;
      }
      toast({
        tone: "success",
        title: "Removed from the team",
        description: "They keep their account and tickets, as a customer. Their open tickets are unassigned.",
      });
    });
  }

  return (
    <>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Remove from the team"
        description="They will lose access to the queue and the staff area, and the tickets they owned go back to unassigned. Their activity in the log is preserved."
        actionLabel="Remove from team"
        onConfirm={remove}
      >
        <DangerSummary
          label="Teammate will be removed"
          value={
            <span className="flex items-center gap-2">
              <Avatar initials={member.initials} size="sm" />
              <span className="text-sm font-medium">{member.name}</span>
              <span className="block text-[13px] text-muted-foreground">{member.email}</span>
            </span>
          }
        />
      </ConfirmDialog>
      <Button
        variant="ghost"
        size="sm"
        onClick={changeRole}
        disabled={pending}
        aria-label={`Make ${member.name} ${nextRole === "admin" ? "an admin" : "an agent"}`}
      >
        {nextRole === "admin" ? "Make admin" : "Make agent"}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="text-danger hover:bg-danger-subtle hover:text-danger"
        onClick={() => setOpen(true)}
        disabled={pending}
        aria-label={`Remove ${member.name} from the team`}
      >
        Remove
      </Button>
    </>
  );
}
