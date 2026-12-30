import { randomUUID } from "node:crypto";
import type { EmailContent } from "./templates.ts";

/**
 * Sending email. One function, three senders, chosen by EMAIL_DRIVER:
 *
 * - "outbox": keeps sent emails in memory and logs a line. The default
 *   outside production: open /dev/mail to read them (or GET
 *   /api/dev/emails, which the e2e tests use). Nothing leaves the machine.
 * - "resend": sends through Resend's HTTP API. Needs RESEND_API_KEY and
 *   EMAIL_FROM (an address on a domain verified with Resend).
 * - "log": delivers nothing and logs one line (recipient, tag, subject),
 *   never the body: emails carry sign-in, reset and invitation links, and
 *   logs are read by more people and kept longer than inboxes. The
 *   production fallback until a provider is configured; it reports
 *   { ok: false } so callers know the email did not go out (an inviter is
 *   then shown the link to pass on).
 *
 * Sending never throws: a failed send is logged and reported as
 * { ok: false }, and callers decide whether that matters (an invitation is
 * still created, and its link is still shown to the inviter).
 */

export interface OutgoingEmail extends EmailContent {
  to: string;
  /** What the email is for, e.g. "invitation", for logs and the outbox. */
  tag: string;
}

export interface StoredEmail extends OutgoingEmail {
  id: number;
  sentAt: string;
}

export type EmailDriver = "outbox" | "resend" | "log";

declare global {
  var __handlyOutbox: StoredEmail[] | undefined;
  var __handlyOutboxSeq: number | undefined;
}

const OUTBOX_LIMIT = 200;

const SEND_ATTEMPTS = 3;
const SEND_TIMEOUT_MS = 10_000;
const RETRY_DELAY_MS = 1_000;

export function emailDriver(env: Record<string, string | undefined> = process.env): EmailDriver {
  const value = env.EMAIL_DRIVER?.trim().toLowerCase();
  if (value === "outbox" || value === "resend" || value === "log") return value;
  return env.NODE_ENV === "production" ? "log" : "outbox";
}

/** Emails held by the "outbox" sender, newest first. Empty for other senders. */
export function readOutbox(): StoredEmail[] {
  return [...(globalThis.__handlyOutbox ?? [])].reverse();
}

export function clearOutbox(): void {
  globalThis.__handlyOutbox = [];
}

function store(email: OutgoingEmail): void {
  const outbox = (globalThis.__handlyOutbox ??= []);
  globalThis.__handlyOutboxSeq = (globalThis.__handlyOutboxSeq ?? 0) + 1;
  outbox.push({ ...email, id: globalThis.__handlyOutboxSeq, sentAt: new Date().toISOString() });
  if (outbox.length > OUTBOX_LIMIT) outbox.splice(0, outbox.length - OUTBOX_LIMIT);
}

async function sendWithResend(email: OutgoingEmail): Promise<{ ok: boolean; error?: string }> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) return { ok: false, error: "RESEND_API_KEY and EMAIL_FROM must be set" };

  const body = JSON.stringify({
    from,
    to: [email.to],
    subject: email.subject,
    html: email.html,
    text: email.text,
    tags: [{ name: "type", value: email.tag }],
  });
  // The same key on every attempt, so a retry after a lost response cannot
  // deliver the email twice.
  const idempotencyKey = randomUUID();

  let error = "";
  for (let attempt = 1; attempt <= SEND_ATTEMPTS; attempt++) {
    if (attempt > 1) await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS * (attempt - 1)));
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body,
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      if (response.ok) return { ok: true };
      error = `Resend responded ${response.status}: ${(await response.text()).slice(0, 200)}`;
      // Too many requests per second, or Resend's own trouble: worth another
      // try. Anything else (bad key, unverified domain) fails the same way.
      if (response.status !== 429 && response.status < 500) break;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    }
  }
  return { ok: false, error };
}

export async function sendEmail(email: OutgoingEmail): Promise<{ ok: boolean }> {
  const driver = emailDriver();
  try {
    if (driver === "resend") {
      const result = await sendWithResend(email);
      if (!result.ok) console.error(`[email] ${email.tag} to ${email.to} failed: ${result.error}`);
      return { ok: result.ok };
    }
    if (driver === "outbox") {
      store(email);
      console.info(`[email] ${email.tag} to ${email.to}: "${email.subject}" (read it at /dev/mail)`);
      return { ok: true };
    }
    console.warn(
      `[email] not sent (no email provider; set EMAIL_DRIVER=resend): ${email.tag} to ${email.to}: "${email.subject}"`,
    );
    return { ok: false };
  } catch (error) {
    console.error(`[email] ${email.tag} to ${email.to} failed`, error);
    return { ok: false };
  }
}
