import type { AiOperationalFilters } from "@barrels/contracts";
import { createHash } from "node:crypto";
import { commercialDisclosurePolicy } from "./hosted-help-config";
import type { OperationalRead } from "./operational-data";
import { operationalCohortAllowed, operationalDisclosure, type DisclosureSource } from "./operational-disclosure";
import type { OperationalPeriod } from "./operational-periods";

export const AI_HELP_HOSTED_OPERATIONAL_EVIDENCE = Symbol("AI_HELP_HOSTED_OPERATIONAL_EVIDENCE");

export interface SyntheticEvidence {
  has(read: OperationalRead): boolean;
  seal?(read: OperationalRead, payload: Record<string, unknown>): boolean;
}

export class HostedOperationalEvidence implements SyntheticEvidence {
  private readonly reads = new WeakSet<OperationalRead>();
  private readonly bodies = new WeakMap<Record<string, unknown>, string>();

  constructor(private readonly enabled: boolean) {}

  needsOperationalCohort(filters: AiOperationalFilters, periods: readonly OperationalPeriod[], asOf: Date) {
    return this.enabled && operationalCohortAllowed(filters, periods, asOf);
  }

  admitOperationalRead(read: OperationalRead, sources: readonly DisclosureSource[]) {
    if (!this.enabled) return read;
    const disclosure = operationalDisclosure(read, sources);
    if (!disclosure) return read;
    // Bind the approved projection to the concrete authorized snapshot for H1 and M1.
    const proof = createHash("sha256").update(JSON.stringify([commercialDisclosurePolicy, read.proof, disclosure, sources])).digest("hex");
    const authorized = { ...read, disclosure, proof };
    this.reads.add(authorized);
    return authorized;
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
