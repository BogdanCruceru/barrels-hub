import { commercialSemanticEnabled, type HostedHelpConfig } from "./hosted-help-config";

export const AI_HELP_SEMANTIC_QUALIFICATION = Symbol("AI_HELP_SEMANTIC_QUALIFICATION");
export const semanticPayloadBytes = 48_000;

export class HostedSemanticQualification {
  private readonly sealed = new WeakMap<Record<string, unknown>, string>();

  private constructor() {}

  static from(config: HostedHelpConfig | null, env: NodeJS.ProcessEnv, platform = process.platform) {
    return commercialSemanticEnabled(config, env, platform) ? new HostedSemanticQualification() : null;
  }

  seal(payload: Record<string, unknown>) {
    this.sealed.set(payload, JSON.stringify(payload));
  }

  permits(payload: Record<string, unknown>) {
    const sealed = this.sealed.get(payload);
    return sealed !== undefined && sealed === JSON.stringify(payload);
  }
}
