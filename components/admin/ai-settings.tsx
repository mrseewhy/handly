"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { AI_OFF_MESSAGE, type AiState } from "@/lib/ai/state";
import { setAiEnabled } from "@/lib/data/actions/ai-settings";

/** Turns AI on or off for the whole workspace. */
export function AiSettings({ state }: { state: AiState }) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function change(enabled: boolean) {
    setError(null);
    startTransition(async () => {
      const result = await setAiEnabled(enabled);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast({ tone: "success", title: enabled ? "AI switched on" : "AI switched off" });
    });
  }

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>
          {state === "on" ? "AI is on" : state === "off" ? "AI is off" : "AI isn't available"}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm leading-relaxed">
        {state === "unavailable" ? (
          <p className="text-muted-foreground">{AI_OFF_MESSAGE.unavailable}</p>
        ) : (
          <>
            <p className="text-muted-foreground">
              When AI is on, each new ticket&apos;s subject and description are sent to Google Gemini to
              suggest a category and priority. When an agent asks for a draft, the conversation and up to
              three similar resolved tickets are sent too, with names and contact details removed from
              the past ones. Internal notes are never sent, and an agent decides what reaches a customer.
            </p>
            <p className="text-muted-foreground">
              When it&apos;s off, nothing from your tickets is sent to Google. Suggestions already made
              stay on their tickets.
            </p>
            <Button variant={state === "on" ? "secondary" : "primary"} onClick={() => change(state !== "on")} disabled={pending}>
              {pending ? "Saving…" : state === "on" ? "Turn AI off" : "Turn AI on"}
            </Button>
          </>
        )}
        {error && (
          <p role="alert" className="text-[13px] text-danger">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
