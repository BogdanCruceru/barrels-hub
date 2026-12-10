"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { redactedEvidence } = require("./phase3-evaluate.cjs");

test("evaluation exports technical metrics without arbitrary ledger fields or raw responses", () => {
  const hidden = "PRIVATE_SYNTHETIC_EVALUATION_TEXT";
  const result = redactedEvidence({ state: "settled", outcome: "answered", charged_nanos: "1500000",
    counted_input: 300, reply: hidden, payload: hidden,
    steps: [{ step: "route_count", dispatch: "sent", finished: "synthetic instant", http: 200,
      countedInput: 300, requestReference: "req_SYNTHETIC01", text: hidden },
    { step: hidden, role: hidden }, { step: "route", dispatch: "not_sent", finished: "synthetic instant",
      reason: hidden, requestReference: hidden }] });
  assert.equal(result.outcome, "answered");
  assert.equal(result.steps.length, 2);
  assert.equal(result.steps[0].requestReference, "req_SYNTHETIC01");
  assert.equal(result.steps[0].countedInput, 300);
  assert.equal(result.steps[1].dispatch, "not_sent");
  assert.equal(result.steps[1].requestReference, undefined);
  assert.ok(!JSON.stringify(result).includes(hidden));
});
