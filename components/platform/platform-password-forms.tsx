"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FieldError, Input, Label } from "@/components/ui/input";
import { platformRequestPasswordReset, platformSetPassword } from "@/lib/data/actions/platform";
import { PLATFORM_FORGOT_PASSWORD, PLATFORM_SIGN_IN } from "@/lib/platform-paths";

/** Asks for a reset link. Always ends on the same message, whether or not the account exists. */
export function PlatformForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();

  if (sent) {
    return (
      <Card>
        <CardContent className="space-y-4 p-6 text-sm">
          <p role="status">
            If <span className="font-medium">{email}</span> has a platform account, a link to choose a new
            password is on its way. It expires in 1 hour.
          </p>
          <Link href={PLATFORM_SIGN_IN} className="font-medium text-primary hover:underline underline-offset-4">
            Back to sign in
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="p-6">
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            startTransition(async () => {
              const result = await platformRequestPasswordReset(email);
              if (result.ok) setSent(true);
              else setError(result.error);
            });
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="platform-reset-email">Email</Label>
            <Input
              id="platform-reset-email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={pending}
              aria-invalid={error ? true : undefined}
            />
            {error && <FieldError role="alert">{error}</FieldError>}
          </div>
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? "Sending…" : "Send reset link"}
          </Button>
          <p className="text-center text-sm">
            <Link href={PLATFORM_SIGN_IN} className="text-muted-foreground hover:text-foreground">
              Back to sign in
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}

/** Chooses a password from an invitation or reset link, then goes to sign-in. */
export function PlatformSetPasswordForm({ token, expired }: { token: string; expired: boolean }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!token || expired) {
    return (
      <Card>
        <CardContent className="space-y-4 p-6 text-sm">
          <p role="alert">
            This link has expired or was already used. Ask a platform admin to resend your invitation, or
            request a new reset link.
          </p>
          <Link href={PLATFORM_FORGOT_PASSWORD} className="font-medium text-primary hover:underline underline-offset-4">
            Request a new link
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="p-6">
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (password.length < 12) return setError("Use at least 12 characters.");
            if (password !== confirm) return setError("The two passwords don't match.");
            setError(null);
            startTransition(async () => {
              const result = await platformSetPassword({ token, password });
              if (result.ok) router.replace(`${PLATFORM_SIGN_IN}?password=set`);
              else setError(result.error);
            });
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="platform-new-password">New password</Label>
            <Input
              id="platform-new-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={pending}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="platform-confirm-password">Repeat the password</Label>
            <Input
              id="platform-confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              disabled={pending}
            />
          </div>
          {error && <FieldError role="alert">{error}</FieldError>}
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? "Saving…" : "Save password"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
