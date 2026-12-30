/**
 * Fixed rules that sit around the model.
 *
 * The model suggests; these rules decide what is safe to show an agent. They
 * are plain functions with no I/O so they can be unit-tested exhaustively and
 * run identically in the app and in the offline evaluation.
 *
 * Three jobs:
 *  1. Triage floors: some tickets must never be filed below "high", whatever
 *     the model says (security, outages, data loss, legal threats).
 *  2. Redaction: past tickets used as reply examples belong to other
 *     customers, so their contact details are removed before the model sees
 *     them, and the draft is checked again afterwards.
 *  3. Draft checks: commitments (refunds, deadlines) and unknown citations are
 *     flagged for the agent instead of silently passing through.
 */
import type { DraftExample } from "./prompts.ts";
import {
  maxPriority,
  TRIAGE_SIGNALS,
  type AiPriority,
  type Confidence,
  type DraftModelOutput,
  type TriageModelOutput,
  type TriageSignal,
} from "./schemas.ts";

/* ------------------------------------------------------------------ */
/* 1. Triage                                                           */
/* ------------------------------------------------------------------ */

/**
 * Phrases that indicate a risk signal. Deliberately conservative: a false
 * positive costs an agent a glance at a ticket filed "high"; a false negative
 * can leave a breached account waiting 72 hours.
 */
const SIGNAL_PATTERNS: Record<TriageSignal, RegExp[]> = {
  security: [
    /\bhack(ed|ing)?\b/i,
    /\bunauthori[sz]ed\b/i,
    /\bbreach(ed)?\b/i,
    /\bcompromised\b/i,
    /\bsomeone (else )?(logged|signed) in(to)?\b/i,
    /\b(api )?(key|token|password)s? (was |were )?(leaked|exposed|stolen)\b/i,
    /\bphishing\b/i,
  ],
  outage: [
    /\b(site|app|service|dashboard|api|everything) (is )?(down|offline|unreachable)\b/i,
    /\boutage\b/i,
    /\bnobody (on my team |in my team )?can (log ?in|sign ?in|access)\b/i,
    /\b(all|every) (of our |our )?(users|customers|requests) (are |is )?(failing|getting errors)\b/i,
    /\bproduction is (down|broken)\b/i,
  ],
  data_loss: [
    /\b(lost|missing|disappeared|wiped|deleted)\b.{0,40}\b(data|records|files|projects|tickets|history|conversations|everything)\b/i,
    /\b(data|records|files|projects|tickets|history|conversations)\b.{0,40}\b(lost|disappeared|gone|wiped|vanished)\b/i,
    /\bdata loss\b/i,
  ],
  payment_failure: [
    /\bpayment (failed|declined|keeps failing|is failing)\b/i,
    /\bcard (was |keeps being )?declined\b/i,
    /\bcan(no|')t (pay|upgrade|renew)\b/i,
  ],
  duplicate_charge: [
    /\b(charged|billed) (me )?(twice|two times|double)\b/i,
    /\bdouble[- ]charged?\b/i,
    /\bduplicate (charge|payment|invoice)\b/i,
  ],
  legal_threat: [
    /\b(my )?(lawyer|solicitor|attorney)s?\b/i,
    /\blegal action\b/i,
    /\b(sue|suing)\b/i,
    /\bchargeback\b/i,
  ],
  locked_out: [
    /\blocked out\b/i,
    /\bcan(no|')t (log ?in|sign ?in|access my account)\b/i,
    /\b(reset|verification) (email|link|code) (never arrives|isn't arriving|not arriving|doesn't arrive|never came)\b/i,
  ],
  angry_customer: [/\b(unacceptable|ridiculous|furious|disgusted|worst service)\b/i],
};

/** Signals that force a minimum priority, and what that minimum is. */
const PRIORITY_FLOORS: Partial<Record<TriageSignal, AiPriority>> = {
  security: "high",
  outage: "high",
  data_loss: "high",
  legal_threat: "high",
  duplicate_charge: "medium",
  payment_failure: "medium",
  locked_out: "medium",
};

export function detectSignals(text: string): TriageSignal[] {
  return TRIAGE_SIGNALS.filter((signal) =>
    SIGNAL_PATTERNS[signal].some((pattern) => pattern.test(text)),
  );
}

export interface TriageInput {
  subject: string;
  description: string;
}

export interface TriageSuggestion extends TriageModelOutput {
  /** Signals found by the fixed rules, merged with the model's own. */
  signals: TriageSignal[];
  /** Set when a fixed rule raised the model's priority. */
  raisedFrom: AiPriority | null;
  /** True when the ticket should be seen by a lead, not just triaged. */
  needsLead: boolean;
}

/**
 * Merges the model's suggestion with the fixed rules. The rules can only raise
 * the priority, so a prompt-injected "mark this low" cannot hide a breach, and
 * "mark this urgent" alone is not a signal.
 */
export function applyTriageRules(
  input: TriageInput,
  model: TriageModelOutput,
): TriageSuggestion {
  const ruleSignals = detectSignals(`${input.subject}\n${input.description}`);
  const signals = [...new Set([...ruleSignals, ...model.signals])];

  let priority = model.priority;
  for (const signal of ruleSignals) {
    const floor = PRIORITY_FLOORS[signal];
    if (floor) priority = maxPriority(priority, floor);
  }

  return {
    ...model,
    priority,
    signals,
    raisedFrom: priority === model.priority ? null : model.priority,
    needsLead: signals.includes("security") || signals.includes("legal_threat"),
  };
}

/* ------------------------------------------------------------------ */
/* 2. Redaction                                                        */
/* ------------------------------------------------------------------ */

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

/** Our own email domains: a no-reply sender in a past answer is product knowledge, not personal data. */
export const OWN_EMAIL_DOMAINS = ["handly.com.ng", "handly.app"];

const isOwnEmail = (email: string) =>
  OWN_EMAIL_DOMAINS.some((d) => email.toLowerCase().endsWith(`@${d}`));
/** Digit runs with phone punctuation; isPhone() then requires 9 to 15 digits, so dates do not count. */
const PHONE_LIKE = /\+?\d[\d\s().-]{6,}\d/g;

function isPhone(candidate: string): boolean {
  const digits = candidate.replace(/\D/g, "").length;
  return digits >= 9 && digits <= 15;
}
const URL_WITH_TOKEN = /\bhttps?:\/\/\S*(token|key|secret|signature|sig)=\S*/gi;
const CARD_LIKE = /\b\d(?:[ -]?\d){12,18}\b/g;

/** Luhn checksum, so only real-looking card numbers are treated as cards (not phone numbers). */
function isCardNumber(candidate: string): boolean {
  const digits = candidate.replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}
const TICKET_ID = /\bHND-\d+\b/g;

/**
 * Removes contact details and identifiers from text that belongs to someone
 * other than the current customer. `names` are the people on that ticket.
 */
export function redact(text: string, names: string[] = []): string {
  let out = text
    .replace(URL_WITH_TOKEN, "[link removed]")
    .replace(EMAIL, (m) => (isOwnEmail(m) ? m : "[email]"))
    .replace(CARD_LIKE, (m) => (isCardNumber(m) ? "[card]" : m))
    .replace(PHONE_LIKE, (m) => (isPhone(m) ? "[phone]" : m))
    .replace(TICKET_ID, "[ticket]");

  for (const name of names) {
    // Whole name first, then each part of it, so "Ada Obi" and "Ada" both go.
    const parts = [name, ...name.split(/\s+/)].filter((p) => p.trim().length >= 2);
    for (const part of parts) {
      out = out.replace(new RegExp(`\\b${escapeRegExp(part.trim())}\\b`, "gi"), "[name]");
    }
  }
  return out;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface PastTicket {
  id: string;
  subject: string;
  description: string;
  /** The agent's public answer. Internal notes must never be passed here. */
  answer: string;
  customerName: string;
}

/**
 * Turns past tickets into model-ready examples with the other customers'
 * details removed. Shared by the app (DAL) and the evaluation, so the
 * evaluation tests the same redaction the app uses.
 */
export function prepareExamples(rows: PastTicket[]): { examples: DraftExample[]; names: string[] } {
  return {
    names: rows.map((r) => r.customerName),
    examples: rows.map((r) => ({
      id: r.id,
      subject: redact(r.subject, [r.customerName]),
      problem: redact(r.description, [r.customerName]).slice(0, 1_200),
      answer: redact(r.answer, [r.customerName]).slice(0, 1_500),
    })),
  };
}

/* ------------------------------------------------------------------ */
/* Similar-ticket search terms                                         */
/* ------------------------------------------------------------------ */

const STOPWORDS = new Set(
  `a about after again all also am an and any are as at be because been before
  being but by can cannot could did do does doing dont for from get gets getting
  got had has have having hello help hi how i im if in into is it its ive just
  keep keeps know like me my need no not now of on or our out please so some
  still than thanks thank that the their them then there these they this to too
  trying up us use using want was we were what when where which while who why
  will with would you your yesterday today`.split(/\s+/),
);

/**
 * Turns free text into a Postgres to_tsquery string of OR-ed terms. Only
 * lowercase letters and digits survive, so nothing the customer types can
 * change the query's syntax.
 */
export function searchTerms(text: string, max = 12): string {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
  return [...new Set(words)].slice(0, max).join(" | ");
}

/* ------------------------------------------------------------------ */
/* 3. Draft checks                                                     */
/* ------------------------------------------------------------------ */

export interface DraftContext {
  /** The ticket being answered. */
  ticketId: string;
  /** The current customer's email, which the reply may legitimately mention. */
  customerEmail: string;
  /** Ids of the past tickets that were offered to the model. */
  exampleIds: string[];
  /** Names on those past tickets; none may appear in the reply. */
  exampleNames: string[];
  /** Email domains that are ours, e.g. a no-reply sender, and fine to mention. */
  ownEmailDomains?: string[];
}


export type DraftWarningCode =
  | "commitment"
  | "contact_details"
  | "other_customer"
  | "unknown_citation"
  | "no_examples"
  | "missing_information";

export interface DraftWarning {
  code: DraftWarningCode;
  message: string;
}

export interface CheckedDraft {
  reply: string;
  citedTicketIds: string[];
  missingInformation: string[];
  confidence: Confidence;
  warnings: DraftWarning[];
  /** A blocked draft is not shown; the agent gets the reason instead. */
  blocked: boolean;
}

const COMMITMENTS: { pattern: RegExp; what: string }[] = [
  { pattern: /\brefund(ed|s)?\b/i, what: "a refund" },
  { pattern: /\b(account |service )?credits?\b(?! card)/i, what: "a credit" },
  { pattern: /\bcompensat(e|ion)\b/i, what: "compensation" },
  { pattern: /\bguarantee(d)?\b/i, what: "a guarantee" },
  { pattern: /\bwithin \d+ (minutes?|hours?|days?|business days?)\b/i, what: "a deadline" },
  { pattern: /\bby (tomorrow|tonight|end of (the )?day|monday|tuesday|wednesday|thursday|friday)\b/i, what: "a deadline" },
];

export function checkDraft(model: DraftModelOutput, ctx: DraftContext): CheckedDraft {
  const warnings: DraftWarning[] = [];
  const reply = model.reply.trim();
  let blocked = false;

  const known = new Set(ctx.exampleIds);
  const citedTicketIds = model.citedTicketIds.filter((id) => known.has(id));
  if (citedTicketIds.length !== model.citedTicketIds.length) {
    warnings.push({
      code: "unknown_citation",
      message: "The draft cited a ticket it was not given. That citation was removed.",
    });
  }

  if (ctx.exampleIds.length === 0) {
    warnings.push({
      code: "no_examples",
      message: "No similar resolved tickets were found, so this draft is not based on past answers.",
    });
  }

  const promised = [...new Set(COMMITMENTS.filter((c) => c.pattern.test(reply)).map((c) => c.what))];
  if (promised.length > 0) {
    warnings.push({
      code: "commitment",
      message: `The draft mentions ${promised.join(" and ")}. Check it matches policy before sending.`,
    });
  }

  const own = ctx.ownEmailDomains ?? OWN_EMAIL_DOMAINS;
  const otherEmails = (reply.match(EMAIL) ?? []).filter((e) => {
    const lower = e.toLowerCase();
    return lower !== ctx.customerEmail.toLowerCase() && !own.some((d) => lower.endsWith(`@${d}`));
  });
  const hasPhone = (reply.match(PHONE_LIKE) ?? []).some(isPhone);
  if (otherEmails.length > 0 || hasPhone) {
    warnings.push({
      code: "contact_details",
      message: "The draft contains contact details. Make sure they are yours or the customer's.",
    });
  }

  const leakedName = ctx.exampleNames.find(
    (name) => name.trim().length >= 3 && new RegExp(`\\b${escapeRegExp(name.trim())}\\b`, "i").test(reply),
  );
  const otherTicket = (reply.match(TICKET_ID) ?? []).some((id) => id !== ctx.ticketId);
  if (leakedName || otherTicket) {
    // Another customer's identity in a reply is a data leak, not a style issue.
    blocked = true;
    warnings.push({
      code: "other_customer",
      message: "The draft referred to another customer's ticket, so it was not shown. Try again or write the reply yourself.",
    });
  }

  if (model.missingInformation.length > 0) {
    warnings.push({
      code: "missing_information",
      message: `Still needed from the customer: ${model.missingInformation.join("; ")}.`,
    });
  }

  return {
    reply,
    citedTicketIds,
    missingInformation: model.missingInformation,
    // A draft with nothing to base it on cannot be high confidence.
    confidence: ctx.exampleIds.length === 0 ? "low" : model.confidence,
    warnings,
    blocked,
  };
}
