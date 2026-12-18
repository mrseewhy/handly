"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { FieldError, FieldHint, Input, Label } from "@/components/ui/input";
import {
  acceptInvitationAsSignedIn,
  acceptInvitationNewAccount,
  type AcceptState,
} from "@/lib/data/actions/invitations";
import { PASSWORD_MIN_LENGTH } from "@/lib/registration";

const initialState: AcceptState = { error: null };

/** New to the workspace: choose a name and password; the account is created and signed in. */
export function AcceptWithNewAccount({ token, email }: { token: string; email: string }) {
  const [state, formAction, pending] = useActionState(acceptInvitationNewAccount, initialState);

  // A real browser navigation to the single-use handoff link, never a
  // client-side or server-side fetch of it (see AcceptState.redirectTo).
  useEffect(() => {
    if (state.redirectTo) window.location.assign(state.redirectTo);
  }, [state.redirectTo]);

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="token" value={token} />
      {state.error && (
        <p role="alert" className="rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="invite-email">Email</Label>
        <Input id="invite-email" value={email} readOnly disabled />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="invite-name">Your name</Label>
        <Input id="invite-name" name="name" autoComplete="name" disabled={pending} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="invite-password">Choose a password</Label>
        <Input
          id="invite-password"
          name="password"
          type="password"
          autoComplete="new-password"
          disabled={pending}
        />
        <FieldHint>At least {PASSWORD_MIN_LENGTH} characters.</FieldHint>
      </div>
      <Button type="submit" className="w-full" disabled={pending || Boolean(state.redirectTo)}>
        {pending || state.redirectTo ? "Joining…" : "Join the team"}
      </Button>
    </form>
  );
}

/** Already signed in as the invited account: one click to accept. */
export function AcceptAsSignedIn({ token }: { token: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function accept() {
    setError(null);
    startTransition(async () => {
      const result = await acceptInvitationAsSignedIn(token);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.replace("/admin");
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      {error && <FieldError>{error}</FieldError>}
      <Button className="w-full" onClick={accept} disabled={pending}>
        {pending ? "Accepting…" : "Accept invitation"}
      </Button>
    </div>
  );
}
