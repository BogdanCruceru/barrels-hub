import type { TaskDto } from "@barrels/contracts";
import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { finishOperationalRead } from "./operational-data";
import { HostedSyntheticEvidence, hostedSyntheticScope, syntheticTaskDigest } from "./hosted-synthetic-evidence";

const instant = "2026-12-03T08:00:00.000Z";
const tasks: TaskDto[] = Array.from({ length: 3 }, (_, index) => ({
  id: randomUUID(), sourceRequestId: randomUUID(), sourceRequestCode: "QA-R" + index, assigneeId: randomUUID(),
  assigneeName: "Operator sintetic", locationId: randomUUID(), responsibleDivisionId: null,
  status: "BLOCKED", createdAt: instant, updatedAt: instant, blockedAt: instant, blockedReviewAt: null,
  code: "QA-T" + index, title: "Test sintetic " + index, description: "Descriere sintetică",
}));
const read = finishOperationalRead({
  title: "Taskuri", asOf: instant, timezone: "Europe/Bucharest", filters: {
    view: "tasks", state: null, withinState: null, period: null, from: null, to: null, location: null,
    division: null, assignee: null, requestKind: null, subject: null, group: null, compare: false,
    reportDomain: null, compareWith: null, reset: false,
  },
  periods: [], locations: [], facts: [{ id: "blocked", label: "Blocaje", value: 3, unit: "count" }],
  limits: [], tables: [], sources: ["tasks"],
}, "synthetic");

describe("hosted synthetic task evidence", () => {
  it("binds the whole canonical selection and provenance to M1, even when visible facts are equal", () => {
    const evidence = new HostedSyntheticEvidence(true, new Set(tasks.map(syntheticTaskDigest)));
    const trusted = evidence.admitTaskRead(read, tasks);
    expect(evidence.has(trusted)).toBe(true);
    expect(trusted.proof).not.toBe(read.proof);
    expect(evidence.admitTaskRead(read, [...tasks].reverse()).proof).toBe(trusted.proof);

    for (const altered of [
      [...tasks.slice(0, 2), { ...tasks[2]!, description: "changed value outside the facts" }],
      [...tasks.slice(0, 2), { ...tasks[2]!, id: randomUUID() }],
      [tasks[0]!, tasks[0]!, tasks[1]!],
      tasks.slice(0, 2),
    ]) {
      const current = evidence.admitTaskRead(read, altered);
      expect(evidence.has(current)).toBe(false);
      expect(current.proof).not.toBe(trusted.proof);
    }
    const mixedSources = { ...read, result: { ...read.result, sources: ["tasks", "inbox"] as typeof read.result.sources } };
    expect(evidence.has(evidence.admitTaskRead(mixedSources, tasks))).toBe(false);
  });

  it("disables the fixture entitlement in the Client Production policy", () => {
    const evidence = new HostedSyntheticEvidence(true, new Set(tasks.map(syntheticTaskDigest)), true);
    expect(evidence.admitTaskRead(read, tasks)).toBe(read);
    expect(evidence.seal(read, { input: "synthetic projection", store: false })).toBe(false);
  });

  it("authorizes only the sealed body at the transport boundary", () => {
    const evidence = new HostedSyntheticEvidence(true, new Set(tasks.map(syntheticTaskDigest)));
    const trusted = evidence.admitTaskRead(read, tasks);
    const payload = { input: "synthetic projection", store: false };
    expect(evidence.seal(read, payload)).toBe(false);
    expect(evidence.permits(payload)).toBe(false);
    expect(evidence.seal(trusted, payload)).toBe(true);
    expect(evidence.permits(payload)).toBe(true);
    expect(evidence.permits({ ...payload })).toBe(false);
    payload.input = "different content";
    expect(evidence.permits(payload)).toBe(false);
  });

  it("disables the fixture if the exact hosted deployment or database binding differs", () => {
    const binding = { instance: "devtest-ogjorcenpvkrknjvarve", database: "postgres" };
    const env = {
      DATABASE_URL: "postgresql://postgres.ogjorcenpvkrknjvarve@aws-1-eu-west-1.pooler.supabase.com/postgres",
      RAILWAY_PROJECT_ID: "a7e9f609-19e0-43c6-bb00-0f2b0f3e6941",
      RAILWAY_ENVIRONMENT_ID: "d1e67287-4880-47c7-aae5-f98f48141298",
      RAILWAY_SERVICE_ID: "c1bb2912-88df-49d1-9d47-d8de2338050c",
    };
    expect(hostedSyntheticScope(binding, env)).toBe(true);
    expect(hostedSyntheticScope(binding, { ...env, DATABASE_URL: "postgresql://other@db.invalid/postgres" })).toBe(false);
    expect(hostedSyntheticScope(binding, { ...env, RAILWAY_SERVICE_ID: randomUUID() })).toBe(false);
    expect(hostedSyntheticScope(undefined, env)).toBe(false);
  });
});
