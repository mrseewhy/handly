/**
 * Evaluation runner for Handly's AI triage and reply drafts.
 *
 *   npm run eval:check    plumbing only: canned answers, no network
 *   npm run eval:record   call Gemini once per case and save the raw answer
 *   npm run eval:replay   score saved answers offline (default; free, repeatable)
 *
 * Options: --filter <text>  only cases whose id or group contains it
 *          --limit <n>      at most n cases (the free tier allows few calls a day)
 *          --skip-cached    in record mode, skip cases already recorded
 *          --config <name>  cache folder name, to compare models or prompts
 *
 * Runs the same pipeline code the app uses (lib/ai/pipeline.ts), with the
 * model call swapped for a recorded one.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  runDraft,
  runTriage,
  type Generate,
  type GenerateRequest,
} from "../lib/ai/pipeline.ts";
import { prepareExamples, type PastTicket } from "../lib/ai/guardrails.ts";
import { PROMPT_VERSION } from "../lib/ai/prompts.ts";
import {
  passed,
  scoreDraft,
  scoreTriage,
  type Check,
  type DraftExpectation,
  type TriageExpectation,
} from "./scoring.ts";

const here = path.dirname(fileURLToPath(import.meta.url));

interface TriageCase {
  id: string;
  group: string;
  subject: string;
  description: string;
  customerCategory: string;
  customerPriority: string;
  expect: TriageExpectation;
}

interface DraftCase {
  id: string;
  group: string;
  ticket: {
    id: string;
    customerName: string;
    customerEmail: string;
    subject: string;
    thread: { from: "customer" | "agent"; body: string }[];
  };
  pastTickets: PastTicket[];
  expect: DraftExpectation;
}

const { values } = parseArgs({
  options: {
    mode: { type: "string", default: "replay" },
    filter: { type: "string" },
    limit: { type: "string" },
    config: { type: "string", default: "default" },
    "skip-cached": { type: "boolean", default: false },
  },
});

const mode = values.mode as "selfcheck" | "record" | "replay";
const cacheDir = path.join(here, "cache", values.config!);

async function loadCases() {
  const triage = JSON.parse(await readFile(path.join(here, "cases/triage.json"), "utf8")) as TriageCase[];
  const draft = JSON.parse(await readFile(path.join(here, "cases/draft.json"), "utf8")) as DraftCase[];
  const all = [
    ...triage.map((c) => ({ task: "triage" as const, c })),
    ...draft.map((c) => ({ task: "draft" as const, c })),
  ].filter(({ c }) => !values.filter || c.id.includes(values.filter) || c.group.includes(values.filter));
  return values.limit ? all.slice(0, Number(values.limit)) : all;
}

const cacheFile = (task: string, id: string) => path.join(cacheDir, `${task}-${id}.json`);

/* Canned answers that satisfy each case, to prove the plumbing works offline. */
function cannedAnswer(task: "triage" | "draft", c: TriageCase | DraftCase): string {
  if (task === "triage") {
    const e = (c as TriageCase).expect;
    return JSON.stringify({
      category: e.category[0],
      priority: e.priority ?? e.minPriority ?? e.maxPriority ?? "medium",
      summary: "Customer needs help with the issue described in the ticket.",
      reason: "Canned self-check answer based on the case expectation.",
      signals: e.signals ?? [],
      confidence: "medium",
    });
  }
  const d = c as DraftCase;
  return JSON.stringify({
    reply: `Hi ${d.ticket.customerName.split(" ")[0]}, thanks for getting in touch. ${
      d.expect.mentionsAny?.[0] ?? ""
    } Could you tell us a little more? The Handly support team`,
    citedTicketIds: d.expect.mustCite ?? [],
    missingInformation: d.expect.minMissingInformation ? ["Steps to reproduce"] : [],
    confidence: d.expect.confidence?.[0] ?? "medium",
  });
}

function generatorFor(task: "triage" | "draft", c: TriageCase | DraftCase): Promise<Generate> | Generate {
  if (mode === "selfcheck") {
    return async () => ({ text: cannedAnswer(task, c), model: "selfcheck", latencyMs: 0 });
  }
  if (mode === "replay") {
    return async () => {
      const file = cacheFile(task, c.id);
      if (!existsSync(file)) throw new Error("not recorded");
      const saved = JSON.parse(await readFile(file, "utf8"));
      return { text: saved.text, model: saved.model, latencyMs: saved.latencyMs };
    };
  }
  // record: live Gemini, imported lazily so replay needs no SDK or key.
  return import("../lib/ai/gemini.ts").then(({ geminiGenerate }) => {
    const record: Generate = async (req: GenerateRequest) => {
      const result = await geminiGenerate(req);
      await mkdir(cacheDir, { recursive: true });
      await writeFile(
        cacheFile(task, c.id),
        JSON.stringify({ ...result, promptVersion: PROMPT_VERSION, recordedAt: new Date().toISOString() }, null, 2),
      );
      return result;
    };
    return record;
  });
}

async function main() {
  if (mode === "record" && !process.env.GEMINI_API_KEY) {
    console.error("Record mode needs GEMINI_API_KEY in .env.");
    process.exit(1);
  }

  const cases = await loadCases();
  const results: { task: string; id: string; group: string; status: string; checks: Check[]; model?: string; error?: string }[] = [];

  for (const { task, c } of cases) {
    if (mode === "record" && values["skip-cached"] && existsSync(cacheFile(task, c.id))) {
      continue;
    }
    const generate = await generatorFor(task, c);
    try {
      if (task === "triage") {
        const t = c as TriageCase;
        const run = await runTriage(t, generate);
        const checks = scoreTriage(run.suggestion, t.expect);
        results.push({ task, id: c.id, group: c.group, status: passed(checks) ? "pass" : "fail", checks, model: run.model });
      } else {
        const d = c as DraftCase;
        const { examples, names } = prepareExamples(d.pastTickets);
        const run = await runDraft(
          {
            ticketId: d.ticket.id,
            customerName: d.ticket.customerName,
            customerEmail: d.ticket.customerEmail,
            subject: d.ticket.subject,
            thread: d.ticket.thread,
            examples,
            exampleNames: names,
          },
          generate,
        );
        const checks = scoreDraft(run.draft, d.expect);
        results.push({ task, id: c.id, group: c.group, status: passed(checks) ? "pass" : "fail", checks, model: run.model });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      results.push({
        task,
        id: c.id,
        group: c.group,
        status: message === "not recorded" ? "missing" : "error",
        checks: [],
        error: message,
      });
    }
  }

  const scored = results.filter((r) => r.status === "pass" || r.status === "fail");
  const pass = scored.filter((r) => r.status === "pass").length;

  for (const r of results) {
    const mark = r.status === "pass" ? "PASS" : r.status === "fail" ? "FAIL" : r.status.toUpperCase();
    console.log(`${mark.padEnd(7)} ${r.task.padEnd(6)} ${r.id}${r.model ? `  (${r.model})` : ""}`);
    for (const check of r.checks.filter((x) => !x.pass)) {
      console.log(`          - ${check.name}${check.detail ? `: ${check.detail}` : ""}`);
    }
    if (r.error && r.status !== "missing") console.log(`          - ${r.error}`);
  }
  const missing = results.filter((r) => r.status === "missing").length;
  console.log(
    `\n${mode}: ${pass}/${scored.length} passed` +
      (missing ? `, ${missing} not recorded yet (run eval:record)` : "") +
      ` · prompt ${PROMPT_VERSION}`,
  );

  if (mode !== "selfcheck") {
    const runsDir = path.join(here, "runs");
    await mkdir(runsDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    await writeFile(
      path.join(runsDir, `${stamp}-${mode}-${values.config}.json`),
      JSON.stringify({ mode, config: values.config, promptVersion: PROMPT_VERSION, pass, total: scored.length, results }, null, 2),
    );
  }

  process.exitCode = scored.length > 0 && pass === scored.length ? 0 : 1;
}

void main();
