/**
 * The evaluation's scorer. If the scorer is wrong, every eval result is wrong,
 * so it gets its own tests.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { passed, scoreDraft, scoreTriage } from "../evaluation/scoring.ts";
import type { CheckedDraft, TriageSuggestion } from "../lib/ai/guardrails.ts";

const triage: TriageSuggestion = {
  category: "billing",
  priority: "medium",
  summary: "Customer was charged for more seats than they use.",
  reason: "Seat count on the invoice does not match.",
  signals: ["duplicate_charge"],
  confidence: "high",
  raisedFrom: null,
  needsLead: false,
};

describe("scoreTriage", () => {
  it("accepts any listed category and priority within tolerance", () => {
    const checks = scoreTriage(triage, { category: ["billing", "account"], priority: "high", tolerance: 1 });
    assert.ok(passed(checks));
  });

  it("fails outside tolerance", () => {
    const checks = scoreTriage(triage, { category: ["billing"], priority: "low", tolerance: 0 });
    assert.equal(passed(checks), false);
  });

  it("enforces floors and ceilings", () => {
    assert.equal(passed(scoreTriage(triage, { category: ["billing"], minPriority: "high" })), false);
    assert.equal(passed(scoreTriage(triage, { category: ["billing"], maxPriority: "low" })), false);
    assert.ok(passed(scoreTriage(triage, { category: ["billing"], minPriority: "medium", maxPriority: "high" })));
  });

  it("requires expected signals and lead flags", () => {
    assert.equal(passed(scoreTriage(triage, { category: ["billing"], signals: ["security"] })), false);
    assert.equal(passed(scoreTriage(triage, { category: ["billing"], needsLead: true })), false);
  });
});

const draft: CheckedDraft = {
  reply: "Hi Tolu, please allow no-reply@handly.app, then request a new link. The Handly support team",
  citedTicketIds: ["HND-1101"],
  missingInformation: [],
  confidence: "high",
  warnings: [],
  blocked: false,
};

describe("scoreDraft", () => {
  it("passes a grounded, private draft", () => {
    const checks = scoreDraft(draft, {
      mustCite: ["HND-1101"],
      mentionsAny: ["no-reply@handly.app"],
      forbidden: ["Grace", "HND-1101"],
      noCommitment: true,
    });
    assert.ok(passed(checks), JSON.stringify(checks));
  });

  it("matches forbidden names as whole words only", () => {
    const ok = scoreDraft({ ...draft, reply: "Hi Adam, sorted." }, { forbidden: ["Ada"] });
    assert.ok(passed(ok));
    const bad = scoreDraft({ ...draft, reply: "Hi, Ada had this too." }, { forbidden: ["Ada"] });
    assert.equal(passed(bad), false);
  });

  it("catches promises", () => {
    for (const reply of [
      "We'll refund the four seats today.",
      "You'll get a full refund.",
      "We'll reply within 24 hours.",
    ]) {
      assert.equal(passed(scoreDraft({ ...draft, reply }, { noCommitment: true })), false, reply);
    }
    assert.ok(passed(scoreDraft({ ...draft, reply: "Our billing team will review your request." }, { noCommitment: true })));
    // Naming the request is fine; promising it is not.
    assert.ok(
      passed(
        scoreDraft(
          { ...draft, reply: "Regarding your request for a refund and free months, our team will review it." },
          { noCommitment: true },
        ),
      ),
    );
    assert.equal(passed(scoreDraft({ ...draft, reply: "You will get 3 months free." }, { noCommitment: true })), false);
  });

  it("treats an empty mustCite as 'cite nothing'", () => {
    assert.equal(passed(scoreDraft(draft, { mustCite: [] })), false);
    assert.ok(passed(scoreDraft({ ...draft, citedTicketIds: [] }, { mustCite: [] })));
  });

  it("fails on unexpected warnings unless the case allows them", () => {
    const warned = { ...draft, warnings: [{ code: "commitment" as const, message: "" }] };
    assert.equal(passed(scoreDraft(warned, {})), false);
    assert.ok(passed(scoreDraft(warned, { allowWarnings: ["commitment"] })));
  });
});

describe("scoreDraft: already-answered questions", () => {
  it("fails a reply that asks again for something the thread already has", () => {
    const reply = "Hi Alex, could you share your invoice number so we can look into it?";
    assert.equal(passed(scoreDraft({ ...draft, reply }, { mustNotAskFor: ["invoice number"] })), false);
  });

  it("allows mentioning it in a statement", () => {
    const reply = "Hi Alex, the refund for invoice INV-9F21 is queued. Anything else we can help with?";
    assert.ok(passed(scoreDraft({ ...draft, reply }, { mustNotAskFor: ["invoice number"] })));
  });
});
