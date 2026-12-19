"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { platformSignIn, type PlatformSignInState } from "@/lib/data/actions/platform";
import { PLATFORM_FORGOT_PASSWORD } from "@/lib/platform-paths";

const initialState: PlatformSignInState = { error: null, email: "" };

/** Sign-in for platform staff (admins and managers). */
export function PlatformSignInForm({ next }: { next: string }) {
  const [state, formAction, pending] = useActionState(platformSignIn, initialState);

  return (
    <Card>
      <CardContent className="p-6">
        <form action={formAction} className="space-y-4" noValidate>
          <input type="hidden" name="next" value={next} />
          {state.error && (
            <p role="alert" className="rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger">
              {state.error}
            </p>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="platform-email">Email</Label>
            <Input
              id="platform-email"
              name="email"
              type="email"
              autoComplete="username"
              defaultValue={state.email}
              disabled={pending}
            />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="platform-password">Password</Label>
              <Link
                href={PLATFORM_FORGOT_PASSWORD}
                className="text-[13px] font-medium text-primary hover:underline underline-offset-4"
              >
                Forgot password?
              </Link>
            </div>
            <Input
              id="platform-password"
              name="password"
              type="password"
              autoComplete="current-password"
              disabled={pending}
            />
          </div>
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
