"use client";

import { useState, useTransition } from "react";
import { ShieldPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { addToTeam } from "@/lib/data/actions/tickets";
import type { Person } from "@/lib/view-types";

/** Adds an existing customer to the team as an agent (promote, not invite). */
export function AddToTeamButton({ user }: { user: Person }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  function confirm() {
    startTransition(async () => {
      const result = await addToTeam(user.id);
      setOpen(false);
      if (!result.ok) {
        toast({ tone: "error", title: "Could not add to the team", description: result.error });
        return;
      }
      toast({
        tone: "success",
        title: "Added to the team",
        description: `${user.name} is now an agent and can work the queue.`,
      });
    });
  }

  return (
    <>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Make this user an agent?"
        description="Agents see every ticket in this workspace, reply to customers and write internal notes. You can make them an admin, or remove them, from the Team page."
        actionLabel="Make agent"
        onConfirm={confirm}
      >
        <p className="text-sm">
          <span className="font-medium">{user.name}</span>{" "}
          <span className="text-muted-foreground">{user.email}</span>
        </p>
      </ConfirmDialog>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setOpen(true)}
        disabled={pending}
        aria-label={`Make ${user.name} an agent`}
      >
        <ShieldPlus className="h-3.5 w-3.5" aria-hidden />
        Make agent
      </Button>
    </>
  );
}
