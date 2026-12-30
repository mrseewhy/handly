/**
 * Email content for every message Handly sends. Pure functions, so they are
 * unit-tested; sending lives in lib/email/send.ts.
 *
 * Each message has a plain-text and an HTML version. The HTML is deliberately
 * simple (one column, inline styles, no images) so it renders in every mail
 * client. Anything that came from a person (names, workspace names) is
 * escaped before it goes into the HTML.
 */

export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

interface EmailBody {
  heading: string;
  paragraphs: string[];
  /** Someone's own words, e.g. an agent's reply. Line breaks are kept. */
  quote?: string;
  button: { label: string; url: string };
  footer: string;
}

/** One column, a heading, paragraphs, an optional quoted message and a single button. */
function layout(options: EmailBody): string {
  const { heading, paragraphs, quote, button, footer } = options;
  const url = escapeHtml(button.url);
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#f6f6f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#18181b">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:8px;border:1px solid #e4e4e7">
      <tr><td style="padding:32px">
        <p style="margin:0 0 16px;font-size:14px;font-weight:600;color:#24358f">Handly</p>
        <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3">${escapeHtml(heading)}</h1>
        ${paragraphs.map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.5">${escapeHtml(p)}</p>`).join("\n        ")}
        ${quote ? `<div style="margin:0 0 16px;padding:12px 16px;background:#f6f6f7;border-left:3px solid #24358f;font-size:15px;line-height:1.5;word-break:break-word">${escapeHtml(quote).replace(/\r?\n/g, "<br>")}</div>` : ""}
        <p style="margin:24px 0"><a href="${url}" style="display:inline-block;padding:10px 18px;background:#24358f;color:#ffffff;text-decoration:none;border-radius:6px;font-size:15px;font-weight:600">${escapeHtml(button.label)}</a></p>
        <p style="margin:0 0 8px;font-size:13px;color:#71717a">Or paste this link into your browser:</p>
        <p style="margin:0 0 24px;font-size:13px;word-break:break-all"><a href="${url}" style="color:#24358f">${url}</a></p>
        <p style="margin:0;font-size:13px;color:#71717a">${escapeHtml(footer)}</p>
      </td></tr>
    </table>
  </body>
</html>`;
}

function textVersion(options: EmailBody): string {
  const quote = options.quote ? [...options.quote.split(/\r?\n/).map((line) => `> ${line}`), ""] : [];
  return [options.heading, "", ...options.paragraphs.flatMap((p) => [p, ""]), ...quote, `${options.button.label}: ${options.button.url}`, "", options.footer].join("\n");
}

function build(subject: string, options: EmailBody): EmailContent {
  // Ticket subjects and names come from people: keep the header to one line.
  return { subject: subject.replace(/\s+/g, " ").trim(), text: textVersion(options), html: layout(options) };
}

/** A staff invitation (lib/data/actions/invitations.ts). */
export function invitationEmail(input: {
  workspace: string;
  inviterName: string;
  role: "admin" | "agent";
  link: string;
}): EmailContent {
  const role = input.role === "admin" ? "an admin" : "an agent";
  return build(`${input.inviterName} invited you to ${input.workspace} on Handly`, {
    heading: `Join ${input.workspace} on Handly`,
    paragraphs: [
      `${input.inviterName} invited you to join ${input.workspace}'s support team as ${role}.`,
      "Use the button below to set up your account. The link works once and expires in 7 days.",
    ],
    button: { label: "Accept invitation", url: input.link },
    footer: "If you were not expecting this invitation, you can ignore this email.",
  });
}

/** An invitation to the platform console (lib/data/actions/platform.ts). */
export function platformStaffInvitationEmail(input: {
  inviterName: string;
  name: string;
  role: "Admin" | "Manager";
  link: string;
}): EmailContent {
  const role = input.role === "Admin" ? "an admin" : "a manager";
  return build(`${input.inviterName} added you to the Handly platform console`, {
    heading: "Set up your platform account",
    paragraphs: [
      `Hi ${input.name}, ${input.inviterName} added you to Handly's platform console as ${role}.`,
      "Use the button below to choose your password. The link works once and expires in 7 days.",
    ],
    button: { label: "Choose a password", url: input.link },
    footer: "If you were not expecting this, you can ignore this email.",
  });
}

/** A password reset (Better Auth's sendResetPassword). */
export function passwordResetEmail(input: { workspace: string; name: string; link: string }): EmailContent {
  return build(`Reset your ${input.workspace} password`, {
    heading: "Reset your password",
    paragraphs: [
      `Hi ${input.name}, someone asked to reset the password for your ${input.workspace} account on Handly.`,
      "Use the button below to choose a new one. The link works once and expires in 1 hour.",
    ],
    button: { label: "Choose a new password", url: input.link },
    footer: "If you did not ask for this, ignore this email: your password stays the same.",
  });
}

/** Email address verification (Better Auth's sendVerificationEmail). */
export function verificationEmail(input: { workspace: string; name: string; link: string; staff?: boolean }): EmailContent {
  return build(`Confirm your email for ${input.workspace}`, {
    heading: "Confirm your email address",
    paragraphs: [
      input.staff
        ? `Hi ${input.name}, please confirm this is your email address for ${input.workspace} on Handly, so password resets and notices reach you.`
        : `Hi ${input.name}, please confirm this is your email address so you can open support tickets with ${input.workspace}.`,
      "The link expires in 24 hours.",
    ],
    button: { label: "Confirm email", url: input.link },
    footer: "If you did not create an account, you can ignore this email.",
  });
}

/* ------------------------------------------------------------------ */
/* Tickets                                                             */
/* ------------------------------------------------------------------ */

/** What happened on a ticket, for the person being emailed about it. */
export type TicketEmailEvent =
  | { type: "received" }
  | { type: "new"; customerName: string; priority: string; message: string }
  | { type: "agent_reply"; authorName: string; message: string }
  | { type: "customer_reply"; authorName: string; message: string }
  | { type: "resolved"; authorName: string }
  | { type: "closed"; authorName: string }
  | { type: "assigned"; authorName: string };

/** Long messages are cut: the button opens the whole thread. */
const QUOTE_LIMIT = 2_000;

function quoted(message: string): string {
  const text = message.trim();
  if (!text) return "(No text: see the attached files on the ticket.)";
  return text.length > QUOTE_LIMIT ? `${text.slice(0, QUOTE_LIMIT).trimEnd()}…` : text;
}

/** A ticket update (lib/email/ticket-emails.ts). */
export function ticketEmail(input: {
  workspace: string;
  ticketId: string;
  subject: string;
  link: string;
  event: TicketEmailEvent;
}): EmailContent {
  const { workspace, ticketId, subject, link, event } = input;
  const title = `[${ticketId}] ${subject}`;
  const toCustomer = {
    button: { label: "Open your ticket", url: link },
    footer: `You're getting this because you opened a ticket with ${workspace}. Reply on the ticket: replies to this email aren't added to it.`,
  };
  const toStaff = {
    button: { label: "Open the ticket", url: link },
    footer: `You're getting this because you're on ${workspace}'s support team. Reply on the ticket: replies to this email aren't added to it.`,
  };

  switch (event.type) {
    case "received":
      return build(`We received your ticket ${title}`, {
        heading: `${workspace} received your ticket`,
        paragraphs: [`Your ticket "${subject}" is ${ticketId}. We'll email you when the team replies.`],
        ...toCustomer,
      });
    case "agent_reply":
      return build(`New reply: ${title}`, {
        heading: `${event.authorName} replied to your ticket`,
        paragraphs: [`About "${subject}":`],
        quote: quoted(event.message),
        ...toCustomer,
      });
    case "resolved":
      return build(`Resolved: ${title}`, {
        heading: "Your ticket was marked resolved",
        paragraphs: [`${event.authorName} marked "${subject}" resolved. If it isn't fixed, reply on the ticket and it reopens.`],
        ...toCustomer,
      });
    case "closed":
      return build(`Closed: ${title}`, {
        heading: "Your ticket was closed",
        paragraphs: [`${event.authorName} closed "${subject}". If you still need help, reply on the ticket and it reopens.`],
        ...toCustomer,
      });
    case "new":
      return build(`New ${event.priority} ticket: ${title}`, {
        heading: `${event.customerName} opened a ticket`,
        paragraphs: [`"${subject}", ${event.priority} priority:`],
        quote: quoted(event.message),
        ...toStaff,
      });
    case "customer_reply":
      return build(`Customer replied: ${title}`, {
        heading: `${event.authorName} replied`,
        paragraphs: [`About "${subject}":`],
        quote: quoted(event.message),
        ...toStaff,
      });
    case "assigned":
      return build(`Assigned to you: ${title}`, {
        heading: "A ticket was assigned to you",
        paragraphs: [`${event.authorName} assigned you "${subject}".`],
        ...toStaff,
      });
  }
}
