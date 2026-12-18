"use client";

import { useState, useTransition } from "react";
import { Mail, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { setMessageHandled } from "@/lib/data/actions/platform";

/** "Mark handled" / "Reopen" for one contact-form message. */
export function MessageActions({ message }: { message: { id: string; name: string; handledAt: string | null } }) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [handled, setHandled] = useState(Boolean(message.handledAt));

  function toggle() {
    const next = !handled;
    startTransition(async () => {
      const result = await setMessageHandled(message.id, next);
      if (!result.ok) {
        toast({ tone: "error", title: "Could not update", description: result.error });
        return;
      }
      setHandled(next);
      toast({
        tone: "success",
        title: next ? "Marked handled" : "Reopened",
        description: next ? `Message from ${message.name} is done.` : `Message from ${message.name} is open again.`,
      });
    });
  }

  return (
    <Button variant={handled ? "ghost" : "secondary"} size="sm" onClick={toggle} disabled={pending}>
      {handled ? (
        <>
          <RotateCcw className="h-3.5 w-3.5" aria-hidden />
          Reopen
        </>
      ) : (
        <>
          <Mail className="h-3.5 w-3.5" aria-hidden />
          Mark handled
        </>
      )}
    </Button>
  );
}
