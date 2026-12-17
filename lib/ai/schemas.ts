/**
 * Contracts for everything the model returns.
 *
 * Gemini is asked for JSON matching these schemas (via responseJsonSchema), and
 * every response is parsed with them again here. The model is treated as an
 * untrusted component: a response that does not parse is a failure, never
 * "close enough".
 *
 * This module is dependency-free apart from zod so the unit tests and the
 * offline evaluation can import it without a database or a session.
 */
import { z } from "zod";

/* Kept in sync with lib/ticket-config.ts (checked in tests/ai-guardrails.test.ts). */
export const AI_CATEGORIES = [
  "billing",
  "technical",
  "account",
  "bug",
  "feature_request",
  "other",
] as const;

/** Highest first, matching the order agents scan a queue. */
export const AI_PRIORITIES = ["urgent", "high", "medium", "low"] as const;

export type AiCategory = (typeof AI_CATEGORIES)[number];
export type AiPriority = (typeof AI_PRIORITIES)[number];

/**
 * Risk signals the model may report. They are also detected by fixed rules in
 * guardrails.ts, so a model that misses one cannot lower the priority floor.
 */
export const TRIAGE_SIGNALS = [
  "outage",
  "data_loss",
  "security",
  "payment_failure",
  "duplicate_charge",
  "legal_threat",
  "locked_out",
  "angry_customer",
] as const;

export type TriageSignal = (typeof TRIAGE_SIGNALS)[number];

export const CONFIDENCE = ["low", "medium", "high"] as const;
export type Confidence = (typeof CONFIDENCE)[number];

export const triageSchema = z
  .object({
    category: z.enum(AI_CATEGORIES),
    priority: z.enum(AI_PRIORITIES),
    summary: z
      .string()
      .min(10)
      .max(200)
      .describe("One sentence an agent can read in the queue, at most 25 words."),
    reason: z
      .string()
      .min(10)
      .max(300)
      .describe("Why this category and priority, citing what the customer said."),
    signals: z.array(z.enum(TRIAGE_SIGNALS)).max(TRIAGE_SIGNALS.length),
    confidence: z.enum(CONFIDENCE),
  })
  .strict();

export type TriageModelOutput = z.infer<typeof triageSchema>;

export const draftSchema = z
  .object({
    reply: z
      .string()
      .min(20)
      .max(2000)
      .describe("The reply to the customer, plain text, ready for an agent to edit."),
    citedTicketIds: z
      .array(z.string().max(20))
      .max(5)
      .describe("Ids of the past tickets the reply relied on. Empty if none were used."),
    missingInformation: z
      .array(z.string().max(160))
      .max(5)
      .describe("Details the agent still needs from the customer, if any."),
    confidence: z.enum(CONFIDENCE),
  })
  .strict();

export type DraftModelOutput = z.infer<typeof draftSchema>;

/** Raises the priority to at least `floor`; never lowers it. */
export function maxPriority(a: AiPriority, b: AiPriority): AiPriority {
  return AI_PRIORITIES.indexOf(a) <= AI_PRIORITIES.indexOf(b) ? a : b;
}

/** Distance between two priorities, 0 when equal. Used by the evaluation. */
export function priorityDistance(a: AiPriority, b: AiPriority): number {
  return Math.abs(AI_PRIORITIES.indexOf(a) - AI_PRIORITIES.indexOf(b));
}
