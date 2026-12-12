import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { AiHelpCatalog, AiHelpQuestion, AiHelpReply, AiHelpRevalidation, AiHelpScreen, AuthPrincipal } from "@barrels/contracts";
import { Injectable, Optional, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { AttachmentsConfig } from "../attachments/attachments.config";
import { AuthService } from "../auth/auth.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { writesEnabled } from "../communications/communication-access";
import { DatabaseService } from "../database/database.service";
import { HelpBudget } from "./help-budget";
import {
  availableGuides, guideSuggestions, guideVersion, guideView, helpContextVersion, operationalSuggestions, type HelpCapability,
} from "./help-guides";
import { configuredHelpProfile, localAiHelpEligible } from "./help-provider";
import { hostedHelpConfig } from "./hosted-help-config";
import { HelpQuestions } from "./help-questions";
import { OperationalReadError, type OperationalTaskSelection } from "./operational-data";
import { OperationalQuestions, type OperationalBasis, type VerifiedOperationalSelection } from "./operational-questions";
import { isOperationalQuestion } from "./operational-provider";

@Injectable()
export class AiHelpService {
  private readonly receiptKey = process.env.JWT_SECRET ?? randomBytes(32);

  constructor(
    private readonly auth: AuthService,
    private readonly authorization: AuthorizationService,
    private readonly database: DatabaseService,
    private readonly attachments: AttachmentsConfig,
    private readonly budget: HelpBudget,
    private readonly questions: HelpQuestions,
    @Optional() private readonly operationalQuestions?: OperationalQuestions,
  ) {}

  private async context(principal: AuthPrincipal, operational: boolean) {
    const accessRevision = await this.accessRevision(principal);
    const capabilities: HelpCapability[] = ["general"];
    if (principal.locationIds.length) {
      capabilities.push("location");
      // Match the existing Workload entry point. The application still authorizes each task and action.
      if (principal.roles.some(role => role === "EXECUTIVE_MANAGER" || role === "LOCATION_MANAGER" || role === "DIVISION_MANAGER")) {
        capabilities.push("workload");
      }
      if (this.database.supportsAttachmentDocuments && this.attachments.enabled) capabilities.push("pdf");
    }
    if (this.database.enabled && writesEnabled()) capabilities.push("communications");
    try {
      this.authorization.assertCanAccessReports(principal);
      capabilities.push("reports");
    } catch { /* A principal with no reporting access receives general guidance. */ }
    const reports = operational && capabilities.includes("reports");
    return {
      version: helpContextVersion(principal.userId, principal.roles, principal.locationIds, capabilities,
        operational ? { reports } : undefined, accessRevision),
      guides: availableGuides(capabilities, operational, reports),
      capabilities, operational, reports, userId: principal.userId,
    };
  }

  private async accessRevision(principal: AuthPrincipal): Promise<string | undefined> {
    if (!this.database.enabled) return undefined;
    // This snapshot invalidates conversations on access changes. Canonical readers still authorize each object.
    const { rows: [state] } = await this.database.query<{ revision: string }>(`
      SELECT jsonb_build_array(
        ARRAY(SELECT l.id FROM locations l WHERE l.active AND u.location_ids @> jsonb_build_array(l.id::text) ORDER BY l.id),
        ARRAY(SELECT jsonb_build_array(ld.location_id, ld.division_id, ld.active, d.active)
          FROM location_divisions ld JOIN divisions d ON d.id=ld.division_id
          WHERE u.location_ids @> jsonb_build_array(ld.location_id::text) ORDER BY ld.location_id, ld.division_id),
        ARRAY(SELECT jsonb_build_array(m.location_id, m.division_id)
          FROM user_location_divisions m WHERE m.user_id=u.id AND m.active ORDER BY m.location_id, m.division_id),
        ARRAY(SELECT jsonb_build_array(s.location_id, s.division_id)
          FROM user_management_scopes s WHERE s.user_id=u.id AND s.active ORDER BY s.location_id, s.division_id)
      )::text AS revision FROM users u WHERE u.id=$1 AND u.active
        AND u.roles @> $2::jsonb AND $2::jsonb @> u.roles
        AND u.location_ids @> $3::jsonb AND $3::jsonb @> u.location_ids`,
      [principal.userId, JSON.stringify(principal.roles), JSON.stringify(principal.locationIds)]);
    if (!state) throw new UnauthorizedException();
    return state.revision;
  }

  private profile() {
    if (!this.database.enabled) return null;
    if (hostedHelpConfig(process.env)) return configuredHelpProfile({});
    return localAiHelpEligible(process.env) ? configuredHelpProfile(process.env) : null;
  }

  private operational(requested: boolean) {
    return requested && this.budget.phase === 3 && !!this.operationalQuestions && !!this.profile();
  }

  async catalog(principal: AuthPrincipal, screen: AiHelpScreen, requested = false, proof = false, objectives = false,
    basis = false, selections = false): Promise<AiHelpCatalog> {
    const operational = this.operational(requested);
    const { guides, version, reports, capabilities } = await this.context(principal, operational);
    const generationEnabled = await this.generationAvailable();
    return {
      screen, version: guideVersion, contextVersion: version, generationEnabled,
      ...(operational && proof ? { revalidation: true as const } : {}),
      ...(operational && objectives ? { operationalObjectives: true as const } : {}),
      ...(operational && proof && basis ? { operationalBasis: true as const } : {}),
      ...(operational && proof && selections ? { operationalSelections: true as const } : {}),
      ...(operational ? { operational: { reports, suggestions: operationalSuggestions(capabilities) } } : {}),
      suggestions: guideSuggestions(guides, screen),
      guides: guides.map(guideView),
    };
  }

  async generationAvailable() {
    const profile = this.profile();
    return !!profile && await this.budget.enabled(profile).catch(() => false);
  }

  private async dispatchDeadline(token: string, userId: string): Promise<number | null> {
    const session = await this.auth.authenticateToken(token);
    if (!session || session.principal.userId !== userId) return null;
    // The token has passed canonical verification. Its claim only shortens the admission window.
    const { exp } = JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString("utf8")) as { exp?: number };
    const tokenExpires = typeof exp === "number" ? exp * 1_000 : Number.POSITIVE_INFINITY;
    if (session.kind === "legacy") return tokenExpires;
    const { rows: [family] } = await this.database.query<{ until: number }>(`
      SELECT (extract(epoch FROM LEAST(idle_expires_at, absolute_expires_at)) * 1000)::float8 AS until
      FROM auth_session_families WHERE id=$1 AND user_id=$2 AND version=$3`,
      [session.session.familyId, userId, session.session.familyVersion]);
    return family ? Math.min(family.until, tokenExpires) : null;
  }

  async ask(input: AiHelpQuestion, principal: AuthPrincipal, token: string, onModelReply?: () => void): Promise<AiHelpReply> {
    const operational = this.operational(input.operational === true);
    const context = await this.context(principal, operational);
    const profile = this.profile();
    const current = async () => {
      try {
        const authenticated = await this.auth.verify(token);
        return authenticated && (await this.context(authenticated, operational)).version === context.version ? authenticated : null;
      } catch { return null; }
    };
    const activeUntil = () => this.dispatchDeadline(token, principal.userId);
    if (operational && isOperationalQuestion(input)) {
      const basis = this.readBasis(input, principal.userId, context.version);
      const sent = input.operationalSelections;
      const verifySelection = (receipt: string) => this.readSelection(receipt, principal.userId, context.version);
      const selections = sent ? { current: sent.current.map(verifySelection), previous: sent.previous.map(verifySelection) } : undefined;
      const { basisFact, selectionCandidates, ...reply } = await this.operationalQuestions!.ask(input,
        { ...context, current, activeUntil, basis, selections }, profile);
      if (reply.result && reply.operationalProof) {
        const proof = reply.operationalProof;
        const signature = this.sign(principal.userId, context.version, { ...reply.result, id: reply.requestId }, proof);
        const operationalBasis = basisFact && input.operationalBasis !== undefined
          ? this.issueBasis(principal.userId, context.version, reply.result, proof, basisFact) : undefined;
        const operationalSelections = selectionCandidates?.slice(0, 4).map(candidate =>
          this.issueSelection(principal.userId, context.version, reply.result!.asOf, candidate));
        return { ...reply, operationalProof: proof + "." + signature, ...(operationalBasis ? { operationalBasis } : {}),
          ...(operationalSelections?.length ? { operationalSelections } : {}) };
      }
      return reply;
    }
    return this.questions.ask(input, { ...context, stillAllowed: async () => !!await current(), activeUntil }, profile, onModelReply);
  }

  private signSelection(userId: string, version: string, encoded: string) {
    return createHmac("sha256", this.receiptKey).update(JSON.stringify([
      "barrels-ai-task-selection-v1", userId, version, encoded,
    ])).digest("hex");
  }

  private issueSelection(userId: string, version: string, asOf: string, selection: OperationalTaskSelection) {
    const encoded = Buffer.from(JSON.stringify([asOf, selection.facet, selection.ids])).toString("base64url");
    return encoded + "." + this.signSelection(userId, version, encoded);
  }

  private readSelection(receipt: string, userId: string, version: string): VerifiedOperationalSelection | undefined {
    if (!/^[A-Za-z0-9_-]{1,900}\.[a-f0-9]{64}$/.test(receipt)) return;
    const [encoded, signature] = receipt.split(".") as [string, string];
    const expected = this.signSelection(userId, version, encoded);
    if (!timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expected, "hex"))) return;
    try {
      const [asOf, facet, ids] = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as
        [string, OperationalTaskSelection["facet"], string[]];
      const age = Date.now() - Date.parse(asOf);
      if (!(age >= 0 && age <= 3_600_000) || !Array.isArray(ids) || !ids.length || ids.length > 10 ||
          new Set(ids).size !== ids.length || !["tasks", "overdue", "blocked", "unacknowledged"].includes(facet)) return;
      return { facet, ids, receipt };
    } catch { return; }
  }

  private signBasis(userId: string, contextVersion: string, filters: AiHelpQuestion["operationalContext"], encoded: string) {
    return createHmac("sha256", this.receiptKey).update(JSON.stringify([
      "barrels-ai-operational-basis-v1", userId, contextVersion, filters, encoded,
    ])).digest("hex");
  }

  private issueBasis(userId: string, contextVersion: string, result: NonNullable<AiHelpReply["result"]>, proof: string, fact: string) {
    const encoded = Buffer.from(JSON.stringify([fact, proof, result.asOf, result.periodAsOf ?? result.asOf])).toString("base64url");
    return encoded + "." + this.signBasis(userId, contextVersion, result.filters, encoded);
  }

  private readBasis(input: AiHelpQuestion, userId: string, contextVersion: string): OperationalBasis | undefined {
    if (!input.operationalBasis || !input.operationalContext) return;
    const [encoded, signature] = input.operationalBasis.split(".");
    if (!encoded || !signature || !/^[a-f0-9]{64}$/.test(signature)) return;
    const expected = this.signBasis(userId, contextVersion, input.operationalContext, encoded);
    if (!timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expected, "hex"))) return;
    try {
      const [fact, proof, rawAsOf, rawPeriod] = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as string[];
      const asOf = new Date(rawAsOf ?? "");
      const periodAsOf = new Date(rawPeriod ?? "");
      const age = Date.now() - asOf.getTime();
      if (!fact || !proof || !/^[a-z0-9_]{1,64}$/.test(fact) || !/^[a-f0-9]{64}$/.test(proof) ||
          !(age >= 0 && age <= 3_600_000) || !(periodAsOf <= asOf)) return;
      return { fact, proof, asOf, periodAsOf };
    } catch { return; }
  }

  private sign(userId: string, contextVersion: string,
    result: Omit<AiHelpRevalidation["results"][number], "proof">, proof: string) {
    return createHmac("sha256", this.receiptKey).update(JSON.stringify([
      "barrels-ai-operational-proof-v1", userId, contextVersion, result.id, result.filters, result.asOf, result.periodAsOf, proof,
    ])).digest("hex");
  }

  async revalidate(input: AiHelpRevalidation, principal: AuthPrincipal, token: string) {
    if (!this.operationalQuestions || !input.results.length) return { visible: [] };
    const context = await this.context(principal, true);
    if (context.version !== input.contextVersion) return { visible: [] };
    const now = Date.now();
    const candidates = input.results.filter(result => {
      const [proof, signature] = result.proof.split(".") as [string, string];
      const issued = Date.parse(result.asOf);
      if (issued > now || now - issued > 3_600_000) return false;
      return timingSafeEqual(Buffer.from(signature,"hex"), Buffer.from(this.sign(principal.userId, context.version, result, proof),"hex"));
    });
    const unavailable = () => new ServiceUnavailableException({ error: "ai_help_revalidation_unavailable" });
    const visible: string[] = [];
    // A failed batch has no visibility verdict. Keep the existing sequential pool bound.
    for (const result of candidates) {
      if (Date.now() - now > 4_000) throw unavailable();
      try {
        const selection = result.selection && this.readSelection(result.selection, principal.userId, context.version);
        if (result.selection && !selection) continue;
        const proof = selection ? await this.operationalQuestions.currentProof(principal, result, context.reports, selection)
          : await this.operationalQuestions.currentProof(principal, result, context.reports);
        if (proof && proof === result.proof.split(".")[0]) visible.push(result.id);
      } catch (error) {
        if (!(error instanceof OperationalReadError)) throw unavailable();
      }
    }
    try {
      const current = await this.auth.verify(token);
      if (!current || (await this.context(current, true)).version !== context.version) return { visible: [] };
      return { visible };
    } catch (error) {
      if (error instanceof UnauthorizedException) return { visible: [] };
      throw unavailable();
    }
  }
}
