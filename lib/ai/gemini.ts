/**
 * Live model calls through Gemini.
 *
 * - Structured output: the response is constrained to the task's JSON Schema,
 *   then parsed again by pipeline.ts.
 * - Fallbacks: if a model is overloaded, rate-limited, retired or slow, the
 *   next one is tried. Errors that another model cannot fix (bad key, bad
 *   request) stop the chain immediately.
 * - Time limits: each attempt and the whole chain are bounded, so a slow
 *   provider cannot hold a server action open.
 */
import { ApiError, GoogleGenAI } from "@google/genai";
import { toJSONSchema } from "zod";
import type { Generate, GenerateRequest, GenerateResult } from "./pipeline.ts";

const DEFAULT_MODELS = ["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];

export function modelCandidates(env: NodeJS.ProcessEnv = process.env): string[] {
  const primary = env.GEMINI_MODEL?.trim();
  const fallbacks = env.GEMINI_FALLBACK_MODELS
    ? env.GEMINI_FALLBACK_MODELS.split(",")
    : DEFAULT_MODELS;
  return [...new Set([primary, ...fallbacks].map((m) => m?.trim()).filter((m): m is string => !!m))];
}

const ATTEMPT_TIMEOUT_MS = 15_000;
const TOTAL_BUDGET_MS = 30_000;

/** Status codes where trying a different model can help. */
const RETRYABLE = new Set([404, 408, 429, 500, 502, 503, 504]);

export class AiUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiUnavailableError";
  }
}

let client: GoogleGenAI | null = null;

export function isAiConfigured(): boolean {
  return !!process.env.GEMINI_API_KEY;
}

function getClient(): GoogleGenAI {
  if (!process.env.GEMINI_API_KEY) {
    throw new AiUnavailableError("AI features are off: GEMINI_API_KEY is not set.");
  }
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return client;
}

export const geminiGenerate: Generate = async (request: GenerateRequest): Promise<GenerateResult> => {
  const ai = getClient();
  const started = Date.now();
  const failures: string[] = [];

  for (const model of modelCandidates()) {
    const remaining = TOTAL_BUDGET_MS - (Date.now() - started);
    if (remaining <= 1_000) break;

    const attemptStarted = Date.now();
    try {
      const response = await ai.models.generateContent({
        model,
        contents: request.prompt,
        config: {
          systemInstruction: request.system,
          responseMimeType: "application/json",
          responseJsonSchema: toJSONSchema(request.schema),
          maxOutputTokens: request.task === "draft" ? 2_048 : 512,
          abortSignal: AbortSignal.timeout(Math.min(ATTEMPT_TIMEOUT_MS, remaining)),
        },
      });
      const text = response.text;
      if (!text) {
        failures.push(`${model}: empty response`);
        continue;
      }
      return { text, model, latencyMs: Date.now() - attemptStarted };
    } catch (error) {
      if (error instanceof ApiError && !RETRYABLE.has(error.status)) {
        // A bad key or a malformed request fails the same way on every model.
        throw new AiUnavailableError(`Gemini rejected the request (${error.status}).`);
      }
      const reason =
        error instanceof ApiError
          ? String(error.status)
          : error instanceof Error && error.name === "TimeoutError"
            ? "timed out"
            : "network error";
      failures.push(`${model}: ${reason}`);
    }
  }

  throw new AiUnavailableError(`No model answered (${failures.join(", ") || "no time left"}).`);
};
