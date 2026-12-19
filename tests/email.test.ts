/**
 * Unit tests for email content and the choice of sender (lib/email).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { emailDriver, sendEmail } from "../lib/email/send.ts";
import { escapeHtml, invitationEmail, passwordResetEmail, verificationEmail } from "../lib/email/templates.ts";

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
