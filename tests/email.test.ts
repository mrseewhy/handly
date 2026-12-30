/**
 * Unit tests for email content and the choice of sender (lib/email).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { emailDriver, sendEmail } from "../lib/email/send.ts";
import { escapeHtml, invitationEmail, passwordResetEmail, ticketEmail, verificationEmail } from "../lib/email/templates.ts";

const link = "https://acme.handly.com/invite/abc?x=1&y=2";

describe("email templates", () => {
  it("builds an invitation with the workspace, inviter, role and link", () => {
    const email = invitationEmail({ workspace: "Acme", inviterName: "Maya", role: "admin", link });
    assert.equal(email.subject, "Maya invited you to Acme on Handly");
    assert.match(email.text, /as an admin/);
    assert.match(email.text, new RegExp(link.replace(/[?&.]/g, "\\$&")));
    // In HTML the link's & is escaped, in both the button and the fallback.
    assert.equal(email.html.split("https://acme.handly.com/invite/abc?x=1&amp;y=2").length - 1, 3);
  });

  it("builds a password reset and an email confirmation", () => {
    const reset = passwordResetEmail({ workspace: "Acme", name: "Alex", link });
    assert.equal(reset.subject, "Reset your Acme password");
    assert.match(reset.text, /expires in 1 hour/);

    const verify = verificationEmail({ workspace: "Acme", name: "Alex", link });
    assert.equal(verify.subject, "Confirm your email for Acme");
    assert.match(verify.text, /open support tickets with Acme/);
  });

  it("escapes names and workspace names in the HTML", () => {
    const email = invitationEmail({
      workspace: `<script>alert(1)</script>`,
      inviterName: `Eve "the" <b>Bold</b>`,
      role: "agent",
      link: `https://x.test/?a="><img src=x>`,
    });
    assert.equal(email.html.includes("<script>"), false);
    assert.equal(email.html.includes("<b>Bold</b>"), false);
    assert.equal(email.html.includes(`"><img`), false);
    assert.match(email.html, /&lt;script&gt;/);
  });

  it("escapes the five HTML-special characters", () => {
    assert.equal(escapeHtml(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });
});

describe("emailDriver", () => {
  it("defaults to the local outbox in development and the log in production", () => {
    assert.equal(emailDriver({ NODE_ENV: "development" }), "outbox");
    assert.equal(emailDriver({ NODE_ENV: "test" }), "outbox");
    assert.equal(emailDriver({ NODE_ENV: "production" }), "log");
  });

  it("uses EMAIL_DRIVER when it names a sender", () => {
    assert.equal(emailDriver({ NODE_ENV: "production", EMAIL_DRIVER: "resend" }), "resend");
    assert.equal(emailDriver({ NODE_ENV: "development", EMAIL_DRIVER: " LOG " }), "log");
    assert.equal(emailDriver({ NODE_ENV: "production", EMAIL_DRIVER: "carrier-pigeon" }), "log");
  });
});

describe("the log sender", () => {
  it("logs one line without the body and reports the email as not sent", async () => {
    const lines: string[] = [];
    const original = { info: console.info, warn: console.warn, error: console.error };
    const capture = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
    const previous = process.env.EMAIL_DRIVER;
    process.env.EMAIL_DRIVER = "log";
    console.info = console.warn = console.error = capture;
    try {
      const result = await sendEmail({
        to: "someone@example.com",
        tag: "password-reset",
        subject: "Reset your password",
        text: "Open https://acme.example.com/api/auth/reset-password/SECRET-TOKEN",
        html: "<a href=\"https://acme.example.com/api/auth/reset-password/SECRET-TOKEN\">Reset</a>",
      });
      assert.equal(result.ok, false);
    } finally {
      Object.assign(console, original);
      if (previous === undefined) delete process.env.EMAIL_DRIVER;
      else process.env.EMAIL_DRIVER = previous;
    }
    assert.equal(lines.length, 1);
    assert.match(lines[0], /password-reset to someone@example.com/);
    assert.doesNotMatch(lines[0], /SECRET-TOKEN/);
  });
});

describe("ticket emails", () => {
  const about = { workspace: "Acme", ticketId: "HND-7", subject: "Card charged twice", link: "https://acme.handly.com/dashboard/tickets/HND-7" };

  it("quotes an agent's reply, keeping its lines, and links to the ticket", () => {
    const email = ticketEmail({ ...about, event: { type: "agent_reply", authorName: "Sam", message: "Hi Alex,\n\nRefunded <today>." } });
    assert.equal(email.subject, "New reply: [HND-7] Card charged twice");
    assert.match(email.text, /> Hi Alex,\n> \n> Refunded <today>\./);
    assert.match(email.text, /Open your ticket: https:\/\/acme\.handly\.com\/dashboard\/tickets\/HND-7/);
    assert.match(email.html, /Hi Alex,<br><br>Refunded &lt;today&gt;\./);
  });

  it("cuts a very long message and explains one with files only", () => {
    const long = ticketEmail({ ...about, event: { type: "customer_reply", authorName: "Alex", message: "x".repeat(9_000) } });
    assert.ok(long.text.length < 3_000);
    assert.match(long.text, /x…/);
    const files = ticketEmail({ ...about, event: { type: "customer_reply", authorName: "Alex", message: " " } });
    assert.match(files.text, /see the attached files/);
  });

  it("keeps line breaks in a ticket's subject out of the email subject", () => {
    const email = ticketEmail({ ...about, subject: "Help\r\nBcc: everyone@example.com", event: { type: "received" } });
    assert.doesNotMatch(email.subject, /[\r\n]/);
  });
});

describe("the Resend sender", () => {
  const email = { to: "a@example.com", tag: "ticket-received", subject: "s", text: "t", html: "h" };

  /** Sends with a fake network that answers `statuses` in order. */
  async function sendWith(statuses: number[]) {
    const keys: (string | null)[] = [];
    const saved = { fetch: globalThis.fetch, error: console.error, env: { ...process.env } };
    Object.assign(process.env, { EMAIL_DRIVER: "resend", RESEND_API_KEY: "test", EMAIL_FROM: "Handly <a@example.com>" });
    console.error = () => {};
    globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
      keys.push(new Headers(init.headers).get("Idempotency-Key"));
      return new Response("{}", { status: statuses[keys.length - 1] });
    }) as typeof fetch;
    try {
      return { result: await sendEmail(email), keys };
    } finally {
      globalThis.fetch = saved.fetch;
      console.error = saved.error;
      process.env = saved.env;
    }
  }

  it("tries again when rate limited, with the same key so nothing is sent twice", async () => {
    const { result, keys } = await sendWith([429, 200]);
    assert.equal(result.ok, true);
    assert.equal(keys.length, 2);
    assert.ok(keys[0]);
    assert.equal(keys[0], keys[1]);
  });

  it("does not repeat a request Resend refused", async () => {
    const { result, keys } = await sendWith([403]);
    assert.equal(result.ok, false);
    assert.equal(keys.length, 1);
  });
});
