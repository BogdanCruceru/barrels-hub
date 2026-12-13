import { createHash } from "node:crypto";
import type { HostedHelpConfig } from "./hosted-help-config";
import { hostedSyntheticScope } from "./hosted-synthetic-evidence";
import { semanticEvidencePayload } from "./semantic-provider";
import { semanticText, type SemanticEvidence } from "./semantic-reads";

export const AI_HELP_SEMANTIC_QUALIFICATION = Symbol("AI_HELP_SEMANTIC_QUALIFICATION");
export const semanticPayloadBytes = 48_000;
const weekMs = 7 * 86_400_000;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const sha256 = /^[a-f0-9]{64}$/;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

function allowlist(value: unknown, pattern: RegExp, limit: number): Set<string> | null {
  if (!Array.isArray(value) || !value.length || value.length > limit ||
      !value.every(item => typeof item === "string" && pattern.test(item))) return null;
  const items = new Set<string>(value);
  return items.size === value.length ? items : null;
}

function instant(value: unknown) {
  if (typeof value !== "string") return NaN;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value ? time : NaN;
}

/** Attest the exact outbound projections, independent of the authorization and freshness proofs. */
export function semanticReadDigest(read: SemanticEvidence) {
  return digest(JSON.stringify([
    semanticEvidencePayload(read, 1).output, semanticEvidencePayload(read, 1, true).output,
  ]));
}

export class HostedSemanticQualification {
  private readonly sealed = new WeakMap<Record<string, unknown>, string>();

  private constructor(readonly asOf: string, private readonly expires: number,
    private readonly users: ReadonlySet<string>, private readonly questions: ReadonlySet<string>,
    private readonly projections: ReadonlySet<string>) {}

  static from(config: HostedHelpConfig | null, env: NodeJS.ProcessEnv, platform = process.platform) {
    if (platform !== "linux" || !config || config.clientProduction || config.commercial || env.AI_HELP_V3_ENABLED !== "true" ||
        env.NODE_TLS_REJECT_UNAUTHORIZED === "0" || !hostedSyntheticScope(config, env) ||
        config.project !== "proj_OaLElekex5cQHcM4Op3Xg4jX" || config.organization !== "org-PoaPJV9I9P65dZ6W3Lri8w23") return null;
    const manifest = env.AI_HELP_V3_SYNTHETIC_QUALIFICATION;
    if (!manifest || manifest.length > 12_000) return null;
    try {
      const value = JSON.parse(manifest) as Record<string, unknown>;
      if (!value || Array.isArray(value) || Object.keys(value).length !== 5) return null;
      const asOf = instant(value.asOf), expires = instant(value.expiresAt);
      const now = Date.now();
      if (!(asOf <= now && expires > now && expires - now <= weekMs)) return null;
      const users = allowlist(value.users, uuid, 8);
      const questions = allowlist(value.questions, sha256, 32);
      const projections = allowlist(value.projections, sha256, 128);
      return users && questions && projections
        ? new HostedSemanticQualification(new Date(asOf).toISOString(), expires, users, questions, projections) : null;
    } catch { return null; }
  }

  active(userId?: string) {
    return Date.now() < this.expires && (userId === undefined || this.users.has(userId));
  }

  permitsQuestion(userId: string, question: string) {
    return this.active(userId) && semanticText(question, 600) === question && this.questions.has(digest(question));
  }

  permitsRead(read: SemanticEvidence) {
    return this.active() && this.projections.has(semanticReadDigest(read));
  }

  seal(userId: string, question: string, reads: readonly SemanticEvidence[], payload: Record<string, unknown>) {
    if (!this.permitsQuestion(userId, question) || !reads.every(read => this.permitsRead(read))) return false;
    this.sealed.set(payload, JSON.stringify(payload));
    return true;
  }

  permits(payload: Record<string, unknown>) {
    const sealed = this.sealed.get(payload);
    return sealed !== undefined && this.active() && sealed === JSON.stringify(payload);
  }
}
