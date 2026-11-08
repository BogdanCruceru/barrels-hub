/** Synthetic-only model. No filesystem, process, provider, or deployment access. */
import { createHash } from "node:crypto";

type Role = "host.txt" | "bridge.txt" | "ui.txt";
type Fixture = { id: string; files: Record<Role, string>; hashes: Record<Role, string> };
type Snapshot = Readonly<{ active: string | null; previous: string | null; revision: number }>;
type Loader = (id: string) => Promise<unknown>;
const roles: Role[] = ["host.txt", "bridge.txt", "ui.txt"];
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const exact = (v: unknown, keys: string[]): v is Record<string, unknown> => record(v) && Object.keys(v).length === keys.length && keys.every(key => Object.hasOwn(v, key));
const validId = (v: unknown): v is string => typeof v === "string" && /^demo-[a-z0-9-]{1,40}$/.test(v);

/** No field in a fixture can represent authenticated provenance or deployment permission. */
export function verifySyntheticPackage(input: unknown, selected: string): boolean {
  if (!validId(selected) || !exact(input, ["id", "files", "hashes"]) || input.id !== selected || !exact(input.files, roles) || !exact(input.hashes, roles)) return false;
  return roles.every(role => {
    const content = (input.files as Record<string, unknown>)[role], hash = (input.hashes as Record<string, unknown>)[role];
    return typeof content === "string" && content.startsWith("SYNTHETIC:") && content.length <= 1024 && typeof hash === "string" && /^[0-9a-f]{64}$/.test(hash) && createHash("sha256").update(content).digest("hex") === hash;
  });
}

export class SimulatedPackageActivation {
  private snapshot: Snapshot = Object.freeze({ active: null, previous: null, revision: 0 });
  private busy = false;
  constructor(private readonly load: Loader, private readonly beforeCommit: () => Promise<void> = async () => {}) {}
  read(): Snapshot { return this.snapshot; }
  async select(id: string): Promise<boolean> { return validId(id) && verifySyntheticPackage(await this.load(id), id); }
  async activate(id: string): Promise<Snapshot> { return this.change("activate", id); }
  async rollback(): Promise<Snapshot> { return this.change("rollback", null); }
  private async change(operation: "activate" | "rollback", id: string | null): Promise<Snapshot> {
    if (this.busy) throw new Error("SIMULATION_BUSY");
    this.busy = true;
    try {
      const old = this.snapshot, target = operation === "rollback" ? old.previous : id;
      if (!target || target === old.active || !await this.select(target)) throw new Error("SIMULATION_PACKAGE_INVALID");
      await this.beforeCommit();
      if (!await this.select(target)) throw new Error("SIMULATION_PACKAGE_INVALID");
      // A single assignment models atomic publication. This is not an OS durability guarantee.
      this.snapshot = Object.freeze({ active: target, previous: old.active, revision: old.revision + 1 });
      return this.snapshot;
    } finally { this.busy = false; }
  }
}

export type SyntheticPackageFixture = Fixture;
