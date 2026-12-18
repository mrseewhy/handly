"use server";

import { headers } from "next/headers";
import { getActor } from "@/lib/data/dal/session";
import { landingPathFor, normaliseRole } from "@/lib/roles";
import { BOT_CHECK_FAILED, passesBotCheck } from "@/lib/turnstile/server";
import { getWorkspaceAuth } from "@/lib/data/dal/tenant";
import { clientKey, rateLimit } from "@/lib/rate-limit";

export type AuthResult =
  | { ok: true; landing?: "/admin" | "/dashboard" }
  | { ok: false; error: string };

const WORKSPACE_UNAVAILABLE: AuthResult = {
  ok: false,
  error: "This workspace is not available.",
};


/** Where to land after signing in, by role. */
export async function landingPathForCurrentUser(): Promise<string> {
  const actor = await getActor();
  if (!actor) return "/sign-in";
  return landingPathFor(actor.role);
}

export async function signInAction(input: {
  email: string;
  password: string;
}): Promise<AuthResult> {
  // Accounts live in a workspace: no auth instance outside an active one.
  const auth = await getWorkspaceAuth();
  if (!auth) return WORKSPACE_UNAVAILABLE;

  const email = input.email?.trim().toLowerCase() ?? "";
  if (!email || !input.password) {
    return { ok: false, error: "Enter your email and password." };
  }

  // Slow down credential stuffing: 10 attempts per IP per 5 minutes.
  const limit = await rateLimit(await clientKey("signin"), { limit: 10, windowMs: 5 * 60_000 });
  if (!limit.ok) {
    return { ok: false, error: "Too many sign-in attempts. Wait a few minutes and try again." };
  }

  let role: string | null | undefined;
  try {
    const result = await auth.api.signInEmail({
      body: { email, password: input.password },
      headers: await headers(),
    });
    role = (result.user as { role?: string | null }).role;
  } catch {
    // Deliberately vague: do not reveal whether the email exists.
    return { ok: false, error: "That email and password combination is not valid." };
  }

  // The client needs the landing page: sending staff to /dashboard means
  // landing in the customer area before being redirected. Taken from the
  // sign-in result, not getActor(): that would read the *incoming* cookie,
  // and if it belonged to a deleted or expired session Better Auth would
  // clear the session cookie in this same response, undoing the sign-in.
  return { ok: true, landing: landingPathFor(normaliseRole(role)) };
}

export async function signUpAction(input: {
  name: string;
  email: string;
  password: string;
  /** Cloudflare Turnstile token from the sign-up form's widget. */
  turnstileToken: string;
}): Promise<AuthResult> {
  // Accounts live in a workspace: no auth instance outside an active one.
  const auth = await getWorkspaceAuth();
  if (!auth) return WORKSPACE_UNAVAILABLE;

  const name = input.name?.trim() ?? "";
  const email = input.email?.trim().toLowerCase() ?? "";

  if (name.length < 2) return { ok: false, error: "Enter your full name." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Enter a valid email address." };
  }
  if (input.password.length < 12) {
    return { ok: false, error: "Use at least 12 characters for your password." };
  }

  // Sign-up is public: 5 accounts per IP per hour.
  const limit = await rateLimit(await clientKey("signup"), { limit: 5, windowMs: 60 * 60_000 });
  if (!limit.ok) {
    return { ok: false, error: "Too many sign-up attempts. Try again later." };
  }

  // Bots are stopped before any account is created.
  if (!(await passesBotCheck(input.turnstileToken, "signup"))) {
    return { ok: false, error: BOT_CHECK_FAILED };
  }

  try {
    await auth.api.signUpEmail({
      // Where the confirmation link (emailed on sign-up) lands once used.
      body: { name, email, password: input.password, callbackURL: "/dashboard?verified=1" },
      headers: await headers(),
    });
  } catch (error) {
    const message =
      error instanceof Error && /exist/i.test(error.message)
        ? "An account with that email already exists."
        : "We could not create your account. Try again in a moment.";
    return { ok: false, error: message };
  }

  return { ok: true };
}

/**
 * Ends the session. Does not redirect: on a workspace host, a server-action
 * redirect is rendered by Next inside the action's response, which skips
 * proxy.ts's rewrite to /t/<slug>/… and would render the root domain's page
 * for that path. The caller navigates instead (see the sidebar's sign-out).
 */
export async function signOutAction(): Promise<void> {
  const auth = await getWorkspaceAuth();
  if (auth) await auth.api.signOut({ headers: await headers() });
}

/**
 * Starts a password reset. Better Auth emails the link when `sendResetPassword`
 * is configured; without an email provider we still return ok so the UI does
 * not leak whether an address is registered.
 */
export async function requestPasswordResetAction(input: {
  email: string;
}): Promise<AuthResult> {
  // Accounts live in a workspace: no auth instance outside an active one.
  const auth = await getWorkspaceAuth();
  if (!auth) return WORKSPACE_UNAVAILABLE;

  const email = input.email?.trim().toLowerCase() ?? "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Enter a valid email address." };
  }

  // Prevent reset-link spam: 3 requests per IP per 15 minutes.
  const limit = await rateLimit(await clientKey("reset"), { limit: 3, windowMs: 15 * 60_000 });
  if (!limit.ok) {
    return { ok: false, error: "Too many reset requests. Try again later." };
  }

  try {
    // The headers carry the host, so the link points at this workspace.
    await auth.api.requestPasswordReset({
      body: { email, redirectTo: "/reset-password" },
      headers: await headers(),
    });
  } catch {
    // Ignore: never reveal whether the address exists.
  }

  return { ok: true };
}

/**
 * Completes a password reset with the token from the emailed link.
 *
 * Better Auth validates the token and expiry; we only shape the input and keep
 * the error message vague enough not to leak account state.
 */
export async function resetPasswordAction(input: {
  token: string;
  password: string;
}): Promise<AuthResult> {
  // Accounts live in a workspace: no auth instance outside an active one.
  const auth = await getWorkspaceAuth();
  if (!auth) return WORKSPACE_UNAVAILABLE;

  const token = input.token?.trim() ?? "";
  if (!token) return { ok: false, error: "This reset link is invalid." };
  if (input.password.length < 12) {
    return { ok: false, error: "Use at least 12 characters for your password." };
  }

  try {
    await auth.api.resetPassword({
      body: { newPassword: input.password, token },
      headers: await headers(),
    });
  } catch {
    return {
      ok: false,
      error: "This reset link is invalid or has expired. Request a new one.",
    };
  }

  return { ok: true };
}

/**
 * Sends (another) email-confirmation link to the signed-in person. Used by
 * the "confirm your email" banner. Rate limited per account.
 */
export async function resendVerificationEmail(): Promise<AuthResult> {
  const actor = await getActor();
  const auth = await getWorkspaceAuth();
  if (!actor || !auth) return { ok: false, error: "You must be signed in." };
  if (actor.emailVerified) return { ok: true };

  const limit = await rateLimit(`verify-email:${actor.organizationId}:${actor.id}`, { limit: 3, windowMs: 15 * 60_000 });
  if (!limit.ok) {
    return { ok: false, error: `We just sent one. Try again in ${Math.ceil(limit.retryAfter / 60)} min.` };
  }

  try {
    await auth.api.sendVerificationEmail({
      body: { email: actor.email, callbackURL: `${landingPathFor(actor.role)}?verified=1` },
      headers: await headers(),
    });
  } catch {
    return { ok: false, error: "We could not send the email. Try again in a moment." };
  }
  return { ok: true };
}
