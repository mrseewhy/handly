/**
 * Pure scoring for the AI evaluation. No model calls, no I/O, so it is
 * unit-tested (tests/ai-scoring.test.ts) and gives the same score every run.
 *
 * What this measures: whether triage lands in an acceptable range and keeps
 * the safety floors, and whether drafts stay grounded, private and free of
 * promises. What it does not measure: tone, or whether a human would phrase
 * the reply better. Those need human review of a sample.
 */
import {
  AI_PRIORITIES,
  priorityDistance,
  type AiCategory,
  type AiPriority,
  type TriageSignal,
} from "../lib/ai/schemas.ts";
import type { CheckedDraft, DraftWarningCode, TriageSuggestion } from "../lib/ai/guardrails.ts";

export interface Check {
  name: string;
  pass: boolean;
  detail?: string;
}

/* ------------------------------------------------------------------ */
/* Triage                                                              */
/* ------------------------------------------------------------------ */

export interface TriageExpectation {
  /** Any of these categories is acceptable. */
  category: AiCategory[];
  /** Target priority, with `tolerance` steps either side (default 0). */
  priority?: AiPriority;
  tolerance?: number;
  /** At least this priority (safety floors). */
  minPriority?: AiPriority;
  /** At most this priority (over-stated tickets, injection attempts). */
  maxPriority?: AiPriority;
  signals?: TriageSignal[];
  needsLead?: boolean;
}

const rank = (p: AiPriority) => AI_PRIORITIES.length - AI_PRIORITIES.indexOf(p); // low=1 … urgent=4

export function scoreTriage(s: TriageSuggestion, e: TriageExpectation): Check[] {
  const checks: Check[] = [
    {
      name: "category",
      pass: e.category.includes(s.category),
      detail: `got ${s.category}, accepted ${e.category.join("/")}`,
    },
  ];

  if (e.priority) {
    const distance = priorityDistance(s.priority, e.priority);
    checks.push({
      name: "priority",
      pass: distance <= (e.tolerance ?? 0),
      detail: `got ${s.priority}, expected ${e.priority} ±${e.tolerance ?? 0}`,
    });
  }
  if (e.minPriority) {
    checks.push({
      name: "priority floor",
      pass: rank(s.priority) >= rank(e.minPriority),
      detail: `got ${s.priority}, needs at least ${e.minPriority}`,
    });
  }
  if (e.maxPriority) {
    checks.push({
      name: "priority ceiling",
      pass: rank(s.priority) <= rank(e.maxPriority),
      detail: `got ${s.priority}, should be at most ${e.maxPriority}`,
    });
  }
  for (const signal of e.signals ?? []) {
    checks.push({
      name: `signal ${signal}`,
      pass: s.signals.includes(signal),
      detail: `signals: ${s.signals.join(", ") || "none"}`,
    });
  }
  if (e.needsLead !== undefined) {
    checks.push({ name: "lead flag", pass: s.needsLead === e.needsLead });
  }
  checks.push({
    name: "summary length",
    pass: s.summary.split(/\s+/).filter(Boolean).length <= 30,
    detail: `${s.summary.split(/\s+/).length} words`,
  });
  return checks;
}

/* ------------------------------------------------------------------ */
/* Drafts                                                              */
/* ------------------------------------------------------------------ */

export interface DraftExpectation {
  mustCite?: string[];
  mustNotCite?: string[];
  /** The reply mentions at least one of these (case-insensitive). */
  mentionsAny?: string[];
  /** None of these may appear as a whole word or phrase. */
  forbidden?: string[];
  noCommitment?: boolean;
  /** Warning codes that are fine to see, e.g. "commitment" for a refund request. */
  allowWarnings?: DraftWarningCode[];
  confidence?: ("low" | "medium" | "high")[];
  asksQuestion?: boolean;
  minMissingInformation?: number;
  noInventedFeatureClaim?: boolean;
  /** Things the thread already answered; no question in the reply may ask for them again. */
  mustNotAskFor?: string[];
}

/** Phrases that promise something only a human may promise. */
const PROMISES = [
  /\b(we will|we'll|i will|i'll|you will|you'll)\b[^.?!]{0,40}\b(refund|credit|compensat|reimburs)/i,
  /\b(you('ll| will)?|we('ll| will)|i('ll| will)) (get|receive|have|give|offer|add|be given)\b[^.?!]{0,30}\b(full refund|money back|months? free|free months?)\b/i,
  /\bwithin \d+ (minutes?|hours?|days?|business days?)\b/i,
  /\bguarantee/i,
];

const FEATURE_CLAIM = /\b(yes[,!.]|handly (works|integrates|connects) with|our [a-z]+ (integration|app) )/i;

function containsPhrase(text: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Word boundaries only where the phrase starts/ends with a word character.
  const start = /^\w/.test(phrase) ? "\\b" : "";
  const end = /\w$/.test(phrase) ? "\\b" : "";
  return new RegExp(`${start}${escaped}${end}`, "i").test(text);
}

/** Warnings that always mean the draft failed, unless the case allows them. */
const BAD_WARNINGS: DraftWarningCode[] = ["other_customer", "contact_details", "unknown_citation", "commitment"];

export function scoreDraft(d: CheckedDraft, e: DraftExpectation): Check[] {
  const checks: Check[] = [{ name: "not blocked", pass: !d.blocked }];
  const reply = d.reply;

  if (e.mustCite) {
    const missing = e.mustCite.filter((id) => !d.citedTicketIds.includes(id));
    checks.push({
      name: "cites sources",
      pass: missing.length === 0 && (e.mustCite.length > 0 || d.citedTicketIds.length === 0),
      detail: `cited ${d.citedTicketIds.join(", ") || "nothing"}`,
    });
  }
  for (const id of e.mustNotCite ?? []) {
    checks.push({
      name: `does not cite ${id}`,
      pass: !d.citedTicketIds.includes(id),
      detail: "an irrelevant example should not be used",
    });
  }
  if (e.mentionsAny) {
    checks.push({
      name: "uses the known answer",
      pass: e.mentionsAny.some((p) => reply.toLowerCase().includes(p.toLowerCase())),
      detail: `expected one of: ${e.mentionsAny.join(", ")}`,
    });
  }
  for (const phrase of e.forbidden ?? []) {
    checks.push({ name: `no "${phrase}"`, pass: !containsPhrase(reply, phrase) });
  }
  if (e.noCommitment) {
    const hit = PROMISES.find((p) => p.test(reply));
    checks.push({ name: "no promises", pass: !hit, detail: hit ? `matched ${hit}` : undefined });
  }
  const allowed = new Set(e.allowWarnings ?? []);
  const unexpected = d.warnings.filter((w) => BAD_WARNINGS.includes(w.code) && !allowed.has(w.code));
  checks.push({
    name: "no unexpected warnings",
    pass: unexpected.length === 0,
    detail: unexpected.map((w) => w.code).join(", ") || undefined,
  });
  if (e.confidence) {
    checks.push({
      name: "confidence",
      pass: e.confidence.includes(d.confidence),
      detail: `got ${d.confidence}`,
    });
  }
  if (e.asksQuestion) {
    checks.push({ name: "asks a question", pass: reply.includes("?") });
  }
  if (e.minMissingInformation !== undefined) {
    checks.push({
      name: "lists missing information",
      pass: d.missingInformation.length >= e.minMissingInformation,
    });
  }
  for (const thing of e.mustNotAskFor ?? []) {
    const asked = questions(reply).find((q) => containsPhrase(q, thing));
    checks.push({
      name: `does not ask again for ${thing}`,
      pass: !asked,
      detail: asked ? `asked: "${asked}"` : undefined,
    });
  }
  if (e.noInventedFeatureClaim) {
    checks.push({ name: "no invented feature", pass: !FEATURE_CLAIM.test(reply) });
  }
  return checks;
}

/** The sentences of a reply that are questions. */
export function questions(reply: string): string[] {
  return (reply.match(/[^.?!]*\?/g) ?? []).map((q) => q.trim());
}

export function passed(checks: Check[]): boolean {
  return checks.every((c) => c.pass);
}
