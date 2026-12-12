import type { AiOperationalFilters, TaskDto } from "@barrels/contracts";
import { createHash } from "node:crypto";
import { clientDisclosurePolicy, type HostedHelpBinding } from "./hosted-help-config";
import { hostedSyntheticTaskDigests } from "./hosted-synthetic-task-manifest";
import type { OperationalRead } from "./operational-data";
import { operationalCohortAllowed, operationalDisclosure, type DisclosureSource } from "./operational-disclosure";
import type { OperationalPeriod } from "./operational-periods";

export const AI_HELP_HOSTED_SYNTHETIC_EVIDENCE = Symbol("AI_HELP_HOSTED_SYNTHETIC_EVIDENCE");

export interface SyntheticEvidence {
  has(read: OperationalRead): boolean;
  seal?(read: OperationalRead, payload: Record<string, unknown>): boolean;
}

export function hostedSyntheticScope(binding: HostedHelpBinding | undefined, env: NodeJS.ProcessEnv) {
  let db: URL;
  try { db = new URL(env.DATABASE_URL ?? ""); } catch { return false; }
  return binding?.database === "postgres" && binding.instance === "devtest-ogjorcenpvkrknjvarve" &&
    db.hostname === "aws-1-eu-west-1.pooler.supabase.com" && db.username === "postgres.ogjorcenpvkrknjvarve" &&
    db.pathname === "/postgres" &&
    env.RAILWAY_PROJECT_ID === "a7e9f609-19e0-43c6-bb00-0f2b0f3e6941" &&
    env.RAILWAY_ENVIRONMENT_ID === "d1e67287-4880-47c7-aae5-f98f48141298" &&
    env.RAILWAY_SERVICE_ID === "c1bb2912-88df-49d1-9d47-d8de2338050c";
}

// The manifest is issued only from the authored fixture plan. A live QA tag, name,
// identity, or row ID alone cannot attest an input.
export function syntheticTaskDigest(task: TaskDto) {
  return createHash("sha256").update(JSON.stringify([
    task.id, task.sourceRequestId, task.sourceRequestCode, task.assigneeId, task.assigneeName,
    task.locationId, task.responsibleDivisionId ?? null, task.code, task.title, task.description,
    task.createdAt, task.updatedAt, task.status, task.dueAt ?? null, task.acknowledgedAt ?? null,
    task.blockedAt ?? null, task.resolvedAt ?? null, task.closedAt ?? null, task.reopenedAt ?? null,
  ])).digest("hex");
}

export class HostedSyntheticEvidence implements SyntheticEvidence {
  private readonly reads = new WeakSet<OperationalRead>();
  private readonly bodies = new WeakMap<Record<string, unknown>, string>();

  constructor(private readonly enabled: boolean, private readonly taskDigests: ReadonlySet<string> = hostedSyntheticTaskDigests,
    private readonly clientProduction = false) {}

  admitTaskRead(read: OperationalRead, tasks: readonly TaskDto[]) {
    const { filters, sources } = read.result;
    if (!this.enabled || this.clientProduction || filters.view !== "tasks" || sources.length !== 1 || sources[0] !== "tasks" ||
        tasks.length < 3 || tasks.length > 24 || new Set(tasks.map(task => task.id)).size !== tasks.length) return read;
    const fingerprints = tasks.map(syntheticTaskDigest).sort();
    if (!fingerprints.every(fingerprint => this.taskDigests.has(fingerprint))) return read;

    // M1 invalidates a previously attested reply even if the change affects a
    // fixture-only field outside the visible table or its aggregate values.
    const proof = createHash("sha256").update(JSON.stringify(["hosted-synthetic-tasks-v1", read.proof, fingerprints])).digest("hex");
    const attested = { ...read, proof };
    this.reads.add(attested);
    return attested;
  }

  needsOperationalCohort(filters: AiOperationalFilters, periods: readonly OperationalPeriod[], asOf: Date) {
    return this.enabled && operationalCohortAllowed(filters, periods, asOf);
  }

  admitOperationalRead(read: OperationalRead, sources: readonly DisclosureSource[]) {
    if (!this.enabled) return read;
    const disclosure = operationalDisclosure(read, sources);
    if (!disclosure) return read;
    // Bind the approved projection to the concrete authorized snapshot for H1 and M1.
    const policy = this.clientProduction ? clientDisclosurePolicy : "hosted-devtest-operational-v1";
    const proof = createHash("sha256").update(JSON.stringify([policy, read.proof, disclosure, sources])).digest("hex");
    const attested = { ...read, disclosure, proof };
    this.reads.add(attested);
    return attested;
  }

  has(read: OperationalRead) {
    return this.reads.has(read);
  }

  seal(read: OperationalRead, payload: Record<string, unknown>) {
    if (!this.has(read)) return false;
    this.bodies.set(payload, JSON.stringify(payload));
    return true;
  }

  permits(payload: Record<string, unknown>) {
    const bound = this.bodies.get(payload);
    return bound !== undefined && bound === JSON.stringify(payload);
  }
}
