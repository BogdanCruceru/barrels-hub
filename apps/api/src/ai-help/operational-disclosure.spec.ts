import type { AiHelpQuestion, AiOperationalFilters } from "@barrels/contracts";
import { describe, expect, it } from "vitest";
import type { OperationalContribution } from "../reporting/report-analytics";
import { finishOperationalRead, metric } from "./operational-data";
import { operationalDisclosure } from "./operational-disclosure";
import { HostedSyntheticEvidence } from "./hosted-synthetic-evidence";
import { operationalPeriods } from "./operational-periods";
import { readNarrativeOutcome, synthesisPayload } from "./operational-provider";

const asOf = new Date("2026-12-12T10:00:00.000Z");
const filters: AiOperationalFilters = { view: "report", period: "custom", reset: false,
  state: null, withinState: null, from: "2026-10-01", to: "2026-10-31", location: null, division: null, assignee: null,
  subject: null, requestKind: null, group: null, compare: false, reportDomain: "tasks", compareWith: null };
const input: AiHelpQuestion = { requestId: "41323aac-b751-41f3-916b-f63893505bac", screen: "reports",
  contextVersion: "a".repeat(64), question: "Ce îmi recomanzi?" };
const local = { location: null, division: null, subject: null, from: null };
const row = (contributor: string, status = "ASSIGNED", location = "PRIVATE_LOCATION"): OperationalContribution =>
  ({ contributor, status, location });
const rows = [row("PRIVATE_CONTRIBUTOR_A", "RESOLVED"), row("PRIVATE_CONTRIBUTOR_B", "RESOLVED"), row("PRIVATE_CONTRIBUTOR_C")];

const setup = (selection: AiOperationalFilters = filters) => finishOperationalRead({
  title: "Test", asOf: asOf.toISOString(), timezone: "Europe/Bucharest", filters: selection,
  periods: operationalPeriods(selection, asOf) ?? [], locations: ["PRIVATE_LOCATION"], sources: ["reports"], limits: [], tables: [],
  facts: [metric("current_tasks", "PRIVATE_TOTAL", 3), metric("current_resolved_tasks", "PRIVATE_RESOLVED", 2),
    metric("current_blocked", "PRIVATE_BLOCKED", 0), metric("current_outstanding", "PRIVATE_OUTSTANDING", 1)],
}, "protected-source", {}, [{ subject: "tasks", dimension: "location", complete: true, groups: [
  { label: "PRIVATE_LOCATION", count: 3 }, { label: "PRIVATE_ALTERNATE_LOCATION", count: 2 },
] }], undefined, undefined, { risks: [{ label: "PRIVATE_LOCATION", total: 3, overdue: 2, blocked: 1 }] });

const project = (read = setup(), data: OperationalContribution[] = rows, complete = true) =>
  operationalDisclosure(read, [{ subject: "tasks", complete, cohorts: [data] }]);

describe("hosted aggregate projection", () => {
  it("binds only the banded Client policy projection and keeps ineligible selections local", () => {
    const policy = new HostedSyntheticEvidence(true, undefined, true);
    const original = setup();
    const cohorts = [{ subject: "tasks" as const, complete: true, cohorts: [rows] }];
    const approved = policy.admitOperationalRead(original, cohorts);
    const payload = synthesisPayload(input, local, approved, "recommend");
    expect(policy.seal(approved, payload)).toBe(true);
    expect(policy.permits(payload)).toBe(true);
    expect(approved.proof).not.toBe(original.proof);
    expect(JSON.parse(String(payload.input)).evidence.facts).toEqual([["current_resolved_tasks", [0, 4], "count"]]);
    expect(JSON.stringify(payload)).not.toMatch(/PRIVATE_|2026-10|outstanding/);
    const selectedPerson = setup({ ...filters, assignee: "me" });
    expect(policy.admitOperationalRead(selectedPerson, cohorts)).toBe(selectedPerson);
    expect(policy.seal(selectedPerson, payload)).toBe(false);
  });

  it("uses a closed calendar cell and hides the denominator when its complement is attributable", () => {
    const read = setup();
    const disclosure = project(read)!;
    expect(disclosure.facts).toEqual({ current_resolved_tasks: [0, 4] });
    const sending = synthesisPayload(input, local, { ...read, disclosure }, "recommend");
    const payload = JSON.parse(String(sending.input));
    expect(payload.evidence.facts).toEqual([["current_resolved_tasks", [0, 4], "count"]]);
    expect(payload.evidence.actions).toEqual([["review_resolution", [1]]]);
    expect(payload.evidence.groups).toEqual([]);
    expect(payload.evidence.signals).toEqual([]);
    expect(payload.evidence.periods).toEqual(["closed_month"]);
    expect(JSON.stringify(sending)).not.toMatch(/PRIVATE_|2026-10|outstanding/);
  });

  it("keeps overlapping, incomplete and personal selections local", () => {
    expect(project(setup(), rows, false)).toBeUndefined();
    expect(project(setup(), [...rows, row("other", "ASSIGNED", "SECOND_LOCATION")])).toBeUndefined();
    expect(project(setup(), Array.from({ length: 60 }, () => row("same", "BLOCKED")))).toBeUndefined();
    for (const change of [{ assignee: "me" }, { group: "location" as const }, { group: "division" as const },
      { state: "blocked" as const }, { period: "last_90_days" as const, from: null, to: null }, { from: "2026-10-02" },
      { from: "2026-10-01", to: "2026-11-30" }, { from: "2026-12-01", to: "2026-12-31" }]) {
      expect(project(setup({ ...filters, ...change }))).toBeUndefined();
    }
  });

  it("keeps state buckets and complements fixed across requests", () => {
    const parties = ["a", "b", "c", "d", "e"];
    const atEdge = parties.map(person => row(person, "RESOLVED"));
    expect(project(setup(), atEdge)).toBeUndefined();
    const covered = [...atEdge, row("f", "RESOLVED")];
    expect(project(setup(), covered)?.facts).toEqual({ current_resolved_tasks: [5, 9], current_tasks: [5, 9] });
  });

  it("binds model actions to the released indicator", () => {
    const read = setup();
    const attested = { ...read, disclosure: project(read)! };
    const output = (action: string) => ({ status: "completed", model: "gpt-6.2-sol", service_tier: "default",
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text",
        text: JSON.stringify({ observations: [1], interpretations: [], recommendations: [{ action, facts: [1] }] }),
      }] }] });
    expect(readNarrativeOutcome(output("review_blocks"), attested, input).validation).toBe("recommendation");
    expect(readNarrativeOutcome(output("review_resolution"), attested, input).validation).toBe("accepted");
  });
});
