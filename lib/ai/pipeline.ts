/**
 * The two AI features as plain functions: build the prompt, call a model,
 * validate, apply the fixed rules.
 *
 * The model call is passed in (`generate`) rather than imported, so the same
 * code runs in the app (live Gemini), in the evaluation (recorded responses)
 * and in unit tests (canned strings). Nothing here touches the database.
 */
import type { z } from "zod";
import {
  applyTriageRules,
  checkDraft,
  type CheckedDraft,
  type DraftContext,
  type TriageInput,
  type TriageSuggestion,
} from "./guardrails.ts";
import {
  draftPrompt,
  draftSystem,
  triagePrompt,
  triageSystem,
  type DraftExample,
} from "./prompts.ts";
import { draftSchema, triageSchema } from "./schemas.ts";

export interface GenerateRequest {
  /** Stable name for the call, used as part of the recording key in evals. */
  task: "triage" | "draft";
  system: string;
  prompt: string;
  /** JSON Schema the response must follow. */
  schema: z.ZodType;
}

export interface GenerateResult {
  text: string;
  model: string;
  latencyMs: number;
}

export type Generate = (request: GenerateRequest) => Promise<GenerateResult>;

export class AiOutputError extends Error {
  readonly raw: string;
  constructor(message: string, raw: string) {
    super(message);
    this.name = "AiOutputError";
    this.raw = raw;
  }
}

/** Parses model text against a schema; anything else is a failure. */
export function parseModelJson<T>(schema: z.ZodType<T>, text: string): T {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new AiOutputError("The model did not return valid JSON.", text);
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new AiOutputError(
      `The model's JSON did not match the schema: ${parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join(".") || "(root)"} ${i.message}`)
        .join("; ")}`,
      text,
    );
  }
  return parsed.data;
}

export interface TriageRun {
  suggestion: TriageSuggestion;
  model: string;
  latencyMs: number;
}

export async function runTriage(
  input: TriageInput & {
    customerCategory: string;
    customerPriority: string;
    /** The workspace's name: the business whose customer wrote the ticket. */
    workspace?: string;
  },
  generate: Generate,
): Promise<TriageRun> {
  const result = await generate({
    task: "triage",
    system: triageSystem(input.workspace),
    prompt: triagePrompt(input),
    schema: triageSchema,
  });
  const model = parseModelJson(triageSchema, result.text);
  return {
    suggestion: applyTriageRules(input, model),
    model: result.model,
    latencyMs: result.latencyMs,
  };
}

export interface DraftInput {
  ticketId: string;
  customerName: string;
  customerEmail: string;
  subject: string;
  thread: { from: "customer" | "agent"; body: string }[];
  /** Already redacted past tickets. */
  examples: DraftExample[];
  /** Names on the past tickets, checked again in the output. */
  exampleNames: string[];
  /** The workspace's name, for context and the sign-off. */
  workspace?: string;
}

export interface DraftRun {
  draft: CheckedDraft;
  model: string;
  latencyMs: number;
}

export async function runDraft(input: DraftInput, generate: Generate): Promise<DraftRun> {
  const result = await generate({
    task: "draft",
    system: draftSystem(input.workspace),
    prompt: draftPrompt(input),
    schema: draftSchema,
  });
  const model = parseModelJson(draftSchema, result.text);
  const ctx: DraftContext = {
    ticketId: input.ticketId,
    customerEmail: input.customerEmail,
    exampleIds: input.examples.map((e) => e.id),
    exampleNames: input.exampleNames,
  };
  return { draft: checkDraft(model, ctx), model: result.model, latencyMs: result.latencyMs };
}
