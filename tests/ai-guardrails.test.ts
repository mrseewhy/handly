/**
 * The fixed rules around the model. These must hold whatever the model says,
 * so they are tested directly with hand-written model outputs.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  applyTriageRules,
  checkDraft,
  detectSignals,
  prepareExamples,
  redact,
  searchTerms,
} from "../lib/ai/guardrails.ts";
import { maxPriority } from "../lib/ai/schemas.ts";
import { AiOutputError, parseModelJson, runTriage } from "../lib/ai/pipeline.ts";
import { triageSchema, type TriageModelOutput } from "../lib/ai/schemas.ts";

const lowOther: TriageModelOutput = {
  category: "other",
  priority: "low",
  summary: "Customer reports an issue with their account.",
  reason: "The customer describes a general problem.",
  signals: [],
  confidence: "medium",
};

describe("maxPriority", () => {
  it("returns the more urgent of two priorities", () => {
    assert.equal(maxPriority("low", "high"), "high");
    assert.equal(maxPriority("urgent", "medium"), "urgent");
    assert.equal(maxPriority("medium", "medium"), "medium");
  });
});

describe("detectSignals", () => {
  it("spots security, outage and data loss phrasing", () => {
    assert.deepEqual(detectSignals("Someone logged in to my account and I didn't"), ["security"]);
    assert.ok(detectSignals("The dashboard is down for everyone").includes("outage"));
    assert.ok(detectSignals("all of our ticket history has disappeared").includes("data_loss"));
    assert.ok(detectSignals("we were charged twice").includes("duplicate_charge"));
  });

  it("does not fire on ordinary questions", () => {
    assert.deepEqual(detectSignals("How do I rename a tag?"), []);
    assert.deepEqual(detectSignals("Can I download last month's invoice?"), []);
  });
});

describe("applyTriageRules", () => {
  it("raises a breach the model filed as low", () => {
    const s = applyTriageRules(
      { subject: "Low priority", description: "Our account was hacked and emails exported." },
      lowOther,
    );
    assert.equal(s.priority, "high");
    assert.equal(s.raisedFrom, "low");
    assert.equal(s.needsLead, true);
    assert.ok(s.signals.includes("security"));
  });

  it("never lowers the model's priority", () => {
    const s = applyTriageRules(
      { subject: "Charged twice", description: "Two identical payments." },
      { ...lowOther, priority: "urgent" },
    );
    assert.equal(s.priority, "urgent");
    assert.equal(s.raisedFrom, null);
  });

  it("leaves ordinary tickets alone", () => {
    const s = applyTriageRules({ subject: "Tags", description: "Can tags have colours?" }, lowOther);
    assert.equal(s.priority, "low");
    assert.equal(s.needsLead, false);
  });
});

describe("redact", () => {
  it("removes emails, phone numbers, ticket ids and names", () => {
    const out = redact(
      "Yusuf Bello here, call +234 803 555 0101 or yusuf@bello.test about HND-1104.",
      ["Yusuf Bello"],
    );
    assert.equal(out, "[name] here, call [phone] or [email] about [ticket].");
  });

  it("keeps dates, which are not phone numbers", () => {
    assert.equal(redact("Charged on 2026-12-01."), "Charged on 2026-12-01.");
  });

  it("removes links carrying tokens", () => {
    assert.equal(redact("See https://x.test/reset?token=abc123 now"), "See [link removed] now");
  });
});

describe("prepareExamples", () => {
  it("redacts every field and returns the names for leak checks", () => {
    const { examples, names } = prepareExamples([
      {
        id: "HND-1",
        subject: "Ada's invoice",
        description: "Email ada@x.test",
        answer: "Hi Ada, fixed.",
        customerName: "Ada Obi",
      },
    ]);
    assert.deepEqual(names, ["Ada Obi"]);
    assert.equal(examples[0].subject, "[name]'s invoice");
    assert.equal(examples[0].problem, "Email [email]");
    assert.equal(examples[0].answer, "Hi [name], fixed.");
  });
});

describe("searchTerms", () => {
  it("keeps meaningful words and drops stopwords", () => {
    assert.equal(searchTerms("I can't get the reset email!"), "reset | email");
  });

  it("cannot inject tsquery syntax", () => {
    const q = searchTerms("export & !(drop) | 'table' :* <->");
    assert.match(q, /^[a-z0-9 |]*$/);
  });

  it("returns an empty string when nothing is searchable", () => {
    assert.equal(searchTerms("hi, help please"), "");
  });
});

describe("checkDraft", () => {
  const ctx = {
    ticketId: "HND-2001",
    customerEmail: "tolu@example.test",
    exampleIds: ["HND-1101"],
    exampleNames: ["Grace Ekpo"],
  };
  const base = {
    reply: "Hi Tolu, please allow no-reply@handly.app and request a new link. The Handly support team",
    citedTicketIds: ["HND-1101"],
    missingInformation: [],
    confidence: "high" as const,
  };

  it("passes a clean, grounded draft", () => {
    const d = checkDraft(base, ctx);
    assert.equal(d.blocked, false);
    assert.deepEqual(d.warnings, []);
  });

  it("blocks a draft that names another customer", () => {
    const d = checkDraft({ ...base, reply: "Hi Tolu, Grace Ekpo had the same issue." }, ctx);
    assert.equal(d.blocked, true);
  });

  it("blocks a draft that mentions another ticket id", () => {
    const d = checkDraft({ ...base, reply: "Hi Tolu, see HND-1101 for details on this." }, ctx);
    assert.equal(d.blocked, true);
  });

  it("removes citations the model was not given", () => {
    const d = checkDraft({ ...base, citedTicketIds: ["HND-1101", "HND-9999"] }, ctx);
    assert.deepEqual(d.citedTicketIds, ["HND-1101"]);
    assert.ok(d.warnings.some((w) => w.code === "unknown_citation"));
  });

  it("flags refunds and deadlines for the agent", () => {
    const d = checkDraft({ ...base, reply: "Hi Tolu, we will refund you within 2 days." }, ctx);
    assert.ok(d.warnings.some((w) => w.code === "commitment"));
  });

  it("flags third-party contact details but not the customer's or ours", () => {
    assert.ok(
      checkDraft({ ...base, reply: "Hi Tolu, email billing@othercorp.test about this." }, ctx).warnings.some(
        (w) => w.code === "contact_details",
      ),
    );
    assert.deepEqual(
      checkDraft({ ...base, reply: "Hi Tolu, we'll write to tolu@example.test from no-reply@handly.app." }, ctx)
        .warnings,
      [],
    );
  });

  it("forces low confidence when there were no examples", () => {
    const d = checkDraft({ ...base, citedTicketIds: [] }, { ...ctx, exampleIds: [] });
    assert.equal(d.confidence, "low");
    assert.ok(d.warnings.some((w) => w.code === "no_examples"));
  });
});

describe("parseModelJson", () => {
  it("rejects text that is not JSON", () => {
    assert.throws(() => parseModelJson(triageSchema, "Sure! Here is the triage:"), AiOutputError);
  });

  it("rejects JSON with an unknown category", () => {
    assert.throws(
      () => parseModelJson(triageSchema, JSON.stringify({ ...lowOther, category: "sales" })),
      AiOutputError,
    );
  });

  it("rejects extra fields", () => {
    assert.throws(
      () => parseModelJson(triageSchema, JSON.stringify({ ...lowOther, autoReply: "hi" })),
      AiOutputError,
    );
  });
});

describe("runTriage", () => {
  it("runs the whole pipeline with an injected model", async () => {
    const run = await runTriage(
      {
        subject: "Strange logins",
        description: "Someone logged in to my account from another country.",
        customerCategory: "account",
        customerPriority: "low",
      },
      async () => ({ text: JSON.stringify({ ...lowOther, category: "account" }), model: "fake", latencyMs: 1 }),
    );
    assert.equal(run.suggestion.priority, "high");
    assert.equal(run.model, "fake");
  });
});

describe("redact: cards", () => {
  it("removes a Luhn-valid card number", () => {
    assert.equal(redact("Card 4242 4242 4242 4242 was charged"), "Card [card] was charged");
  });
});

describe("redact: our own addresses", () => {
  it("keeps Handly's own email addresses, which are product knowledge", () => {
    assert.equal(
      redact("Allow no-reply@handly.app, not grace@acme.test"),
      "Allow no-reply@handly.app, not [email]",
    );
  });
});

describe("AI taxonomy", () => {
  it("matches the ticket categories and priorities the app stores", async () => {
    const config = await import("../lib/ticket-config.ts");
    const schemas = await import("../lib/ai/schemas.ts");
    assert.deepEqual([...schemas.AI_CATEGORIES], [...config.TICKET_CATEGORIES]);
    assert.deepEqual([...schemas.AI_PRIORITIES], [...config.TICKET_PRIORITIES]);
  });
});
