"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { LegalNotice } from "@/components/auth/legal-notice";
import { TurnstileWidget, type TurnstileHandle } from "@/components/auth/turnstile-widget";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FieldError, FieldHint, Input, Label } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import {
  checkSubdomain,
  registerOrganization,
  type RegisterState,
} from "@/lib/data/actions/register";
import { PASSWORD_MIN_LENGTH, suggestSubdomain } from "@/lib/registration";

const initialState: RegisterState = { error: null, fieldErrors: {}, values: {} };

type Availability =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "free"; slug: string }
  | { state: "unavailable"; reason: string };

/**
 * Root-domain sign-up: creates an organisation, its owner account and the
 * subdomain, then lands the owner in their new workspace, signed in.
 */
export function RegisterForm({
  rootDomain,
  turnstileSiteKey,
  defaultOrganizationName = "",
}: {
  rootDomain: string;
  /** Carried over from the home page's address builder (`/register?name=`). */
  defaultOrganizationName?: string;
  /** Null when production has no Turnstile keys: sign-up is then unavailable. */
  turnstileSiteKey: string | null;
}) {
  const turnstile = useRef<TurnstileHandle>(null);
  const [botToken, setBotToken] = useState("");
  const [state, formAction, pending] = useActionState(
    async (previous: RegisterState, formData: FormData) => {
      try {
        return await registerOrganization(previous, formData);
      } finally {
        // Turnstile tokens are single-use: get a fresh one for any retry.
        turnstile.current?.reset();
      }
    },
    initialState,
  );
  const [organizationName, setOrganizationName] = useState(
    state.values.organizationName ?? defaultOrganizationName,
  );
  const [subdomain, setSubdomain] = useState(
    state.values.subdomain ?? suggestSubdomain(defaultOrganizationName),
  );
  // Suggest a subdomain from the name until the person types their own.
  const [subdomainEdited, setSubdomainEdited] = useState(Boolean(state.values.subdomain));
  const [availability, setAvailability] = useState<Availability>({ state: "idle" });
  const [, startChecking] = useTransition();

  // Open the handoff link with a real browser navigation (see RegisterState.redirectTo).
  useEffect(() => {
    if (state.redirectTo) window.location.assign(state.redirectTo);
  }, [state.redirectTo]);

  function check(value: string) {
    if (!value) {
      setAvailability({ state: "idle" });
      return;
    }
    setAvailability({ state: "checking" });
    startChecking(async () => {
      const result = await checkSubdomain(value);
      setAvailability(
        result.ok ? { state: "free", slug: result.slug } : { state: "unavailable", reason: result.reason },
      );
    });
  }

  // A name carried over from the home page: check its address straight away.
  const checkedDefault = useRef(false);
  useEffect(() => {
    if (checkedDefault.current || !defaultOrganizationName || state.values.subdomain) return;
    checkedDefault.current = true;
    check(suggestSubdomain(defaultOrganizationName));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const subdomainError =
    state.fieldErrors.subdomain ??
    (availability.state === "unavailable" ? availability.reason : undefined);

  return (
    <Card>
      <CardContent className="p-6">
        <form action={formAction} className="space-y-4" noValidate>
          {state.error && (
            <p role="alert" className="rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger">
              {state.error}
            </p>
          )}

          <Field id="organizationName" label="Organisation name" error={state.fieldErrors.organizationName}>
            <Input
              id="organizationName"
              name="organizationName"
              autoComplete="organization"
              placeholder="Acme Inc."
              value={organizationName}
              onChange={(e) => {
                setOrganizationName(e.target.value);
                if (!subdomainEdited) setSubdomain(suggestSubdomain(e.target.value));
              }}
              onBlur={() => !subdomainEdited && check(subdomain)}
              disabled={pending}
              aria-invalid={state.fieldErrors.organizationName ? true : undefined}
            />
          </Field>

          <Field
            id="subdomain"
            label="Your Handly address"
            error={subdomainError}
            hint={
              availability.state === "free" ? (
                <span className="inline-flex items-center gap-1 text-success">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                  {availability.slug}.{rootDomain} is available
                </span>
              ) : (
                "Lowercase letters, numbers and hyphens. It cannot be changed later."
              )
            }
          >
            <div
              className={cn(
                "flex h-9 items-stretch overflow-hidden rounded-md border bg-surface",
                "focus-within:border-primary focus-within:ring-2 focus-within:ring-ring",
                subdomainError ? "border-danger" : "border-border-strong",
              )}
            >
              <input
                id="subdomain"
                name="subdomain"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="acme"
                value={subdomain}
                onChange={(e) => {
                  setSubdomainEdited(true);
                  setSubdomain(e.target.value.toLowerCase());
                  setAvailability({ state: "idle" });
                }}
                onBlur={() => check(subdomain)}
                disabled={pending}
                aria-invalid={subdomainError ? true : undefined}
                aria-describedby="subdomain-hint"
                className="min-w-0 flex-1 bg-transparent px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              <span className="flex items-center border-l border-border bg-surface-muted px-3 text-sm text-muted-foreground">
                .{rootDomain}
              </span>
            </div>
          </Field>

          <Field id="name" label="Your name" error={state.fieldErrors.name}>
            <Input
              id="name"
              name="name"
              autoComplete="name"
              defaultValue={state.values.name}
              disabled={pending}
              aria-invalid={state.fieldErrors.name ? true : undefined}
            />
          </Field>

          <Field id="email" label="Work email" error={state.fieldErrors.email}>
            <Input
              id="email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="you@company.com"
              defaultValue={state.values.email}
              disabled={pending}
              aria-invalid={state.fieldErrors.email ? true : undefined}
            />
          </Field>

          <Field
            id="password"
            label="Password"
            error={state.fieldErrors.password}
            hint={`At least ${PASSWORD_MIN_LENGTH} characters.`}
          >
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="new-password"
              disabled={pending}
              aria-invalid={state.fieldErrors.password ? true : undefined}
            />
          </Field>

          {turnstileSiteKey ? (
            <TurnstileWidget ref={turnstile} siteKey={turnstileSiteKey} action="register" onToken={setBotToken} />
          ) : (
            <p role="alert" className="text-[13px] text-danger">
              Sign-up is temporarily unavailable. Please try again later.
            </p>
          )}

          <Button type="submit" className="w-full" disabled={pending || !botToken || Boolean(state.redirectTo)}>
            {pending || state.redirectTo ? "Creating your workspace…" : "Create workspace"}
          </Button>
          <p className="text-center text-[13px] text-muted-foreground">
            You will be the workspace owner, and can invite your team next.
          </p>
          <LegalNotice />
        </form>
      </CardContent>
    </Card>
  );
}

function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <FieldError id={`${id}-error`} className="mt-1">
          {error}
        </FieldError>
      ) : hint ? (
        <FieldHint id={`${id}-hint`}>{hint}</FieldHint>
      ) : null}
    </div>
  );
}
