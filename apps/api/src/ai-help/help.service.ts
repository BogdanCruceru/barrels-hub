import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { aiHelpContextualPresentation, aiHelpDefaultPreferences, aiHelpGeneralGuides, splitAiHelpFormat, type AiHelpCatalog, type AiHelpPreferences, type AiHelpQuestion,
  type AiHelpReply, type AiHelpRevalidation, type AiHelpSavedOpen, type AiHelpSavedSnapshot, type AiHelpScreen, type AuthPrincipal } from "@barrels/contracts";
import { ConflictException, Injectable, NotFoundException, Optional, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { AttachmentsConfig } from "../attachments/attachments.config";
import { AuthService } from "../auth/auth.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { writesEnabled } from "../communications/communication-access";
import { DatabaseService } from "../database/database.service";
import { HelpBudget } from "./help-budget";
import {
  availableGuides, contextualHelpSuggestions, guideSuggestions, guideVersion, guideView, helpContextVersion,
  normalizeHelpText, operationalSuggestions, restrictedHelpInput, unavailableAssistantCapability, type HelpCapability,
} from "./help-guides";
import { configuredHelpProfile, localAiHelpEligible } from "./help-provider";
import { hostedHelpConfig } from "./hosted-help-config";
import { HelpQuestions } from "./help-questions";
import { AiHelpPreferencesStore } from "./help-preferences-store";
import { AiHelpSavedStore } from "./help-saved-store";
import { OperationalReadError, type OperationalTaskSelection } from "./operational-data";
import { OperationalQuestions, type OperationalBasis, type VerifiedOperationalSelection } from "./operational-questions";
import { isOperationalQuestion } from "./operational-provider";
import { exactSemanticProfile } from "./semantic-provider";
import { SemanticQuestions, semanticReceiptLifetimeMs, type SemanticContext } from "./semantic-questions";
import { semanticText } from "./semantic-reads";

// The existing access snapshot already contains the active locations visible to this principal.
function hasActiveHelpLocations(revision?: string): boolean {
  return revision !== undefined && (JSON.parse(revision) as [string[]])[0].length > 0;
}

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
    @Optional() private readonly saved?: AiHelpSavedStore,
    @Optional() private readonly preferences?: AiHelpPreferencesStore,
    @Optional() private readonly semanticQuestions?: SemanticQuestions,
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
      capabilities, operational, reports, accessRevision, userId: principal.userId,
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
    basis = false, selections = false, saved = false, personalize = false, semantic = false): Promise<AiHelpCatalog> {
    const operational = this.operational(requested);
    const { guides, version, reports, capabilities, accessRevision } = await this.context(principal, operational);
    const [generationEnabled, preferences] = await Promise.all([
      this.generationAvailable(), personalize && this.database.enabled ? this.preferences?.load(principal.userId) : undefined,
    ]);
    const scoped = preferences !== undefined && operational && hasActiveHelpLocations(accessRevision);
    const adapted = scoped ? contextualHelpSuggestions(capabilities, screen) : [];
    const baseline = guideSuggestions(guides, screen);
    return {
      screen, version: guideVersion, contextVersion: version, generationEnabled,
      ...(semantic ? { limits: this.budgetLimits } : {}),
      ...(semantic && operational && proof && generationEnabled && await this.semanticQuestions?.available(this.profile(), principal.userId) ? { semantic: true as const } : {}),
      ...(operational && proof ? { revalidation: true as const } : {}),
      ...(operational && objectives ? { operationalObjectives: true as const } : {}),
      ...(operational && proof && basis ? { operationalBasis: true as const } : {}),
      ...(operational && proof && selections ? { operationalSelections: true as const } : {}),
      ...(operational && proof && selections && saved && await this.saved?.available() ? { savedConversations: true as const } : {}),
      ...(operational ? { operational: { reports, suggestions: operationalSuggestions(capabilities) } } : {}),
      ...(preferences !== undefined ? { personalization: {
        preferences, suggestions: adapted.length ? adapted : baseline.map(guide => guide.title),
      } } : {}),
      suggestions: baseline,
      guides: guides.map(guideView),
    };
  }

  async updatePreferences(principal: AuthPrincipal, preferences: AiHelpPreferences | null) {
    if (!this.database.enabled || !this.preferences?.enabled) {
      throw new NotFoundException({ error: "ai_help_preferences_disabled" });
    }
    return { preferences: await this.preferences.update(principal.userId, preferences) };
  }

  get budgetLimits() { return this.budget.limits; }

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

  async ask(input: AiHelpQuestion, principal: AuthPrincipal, token: string, onModelReply?: () => void,
    personalize = false): Promise<AiHelpReply> {
    const operational = this.operational(input.operational === true);
    const preferences = personalize && this.preferences?.enabled ? this.preferences : undefined;
    if (preferences && !input.semantic) {
      const { question } = splitAiHelpFormat(input.question);
      // A presentation directive cannot remove a refusal that applies to the actual input.
      if (question !== input.question && !aiHelpContextualPresentation(input.question) && !restrictedHelpInput(input.question) &&
          !unavailableAssistantCapability(input.question, operational)) input = { ...input, question };
    }
    const context = await this.context(principal, operational);
    const profile = this.profile();
    const current = async () => {
      try {
        const authenticated = await this.auth.verify(token);
        return authenticated && (await this.context(authenticated, operational)).version === context.version ? authenticated : null;
      } catch { return null; }
    };
    const activeUntil = () => this.dispatchDeadline(token, principal.userId);
    const exactGuide = input.semantic && context.guides.find(guide =>
      normalizeHelpText(guide.title).trim() === normalizeHelpText(input.question).trim());
    if (exactGuide) {
      if (input.contextVersion !== context.version || !await current()) {
        return { requestId: input.requestId, status: "access_changed", text: "Sesiunea sau accesul s-a schimbat.", sources: [] };
      }
      return { requestId: input.requestId, status: "guide", text: exactGuide.steps.join(" ").slice(0, 1_200), sources: [guideView(exactGuide)] };
    }
    if (input.semantic && !/^(?:salut|bun[aă](?: ziua| seara| diminea[tț]a)?|hei)[!. ]*$/i.test(input.question)) {
      const semantic = this.semanticQuestions;
      if (!input.revalidation || !operational || !exactSemanticProfile(profile) || !semantic || !await semantic.available(profile, principal.userId)) {
        return { requestId: input.requestId, status: "access_changed", text: "Modul de analiză s-a schimbat. Actualizează conversația.", sources: [] };
      }
      const previous = input.semanticPrevious && this.readSemantic(input.semanticPrevious, principal.userId, context.version);
      if (input.semanticPrevious && !previous) {
        return { requestId: input.requestId, status: "access_changed", text: "Selecția precedentă nu mai poate fi verificată.", sources: [] };
      }
      const legacy = previous ? [] : (input.operationalSelections?.current ?? []).map(receipt =>
        this.readSelection(receipt, principal.userId, context.version));
      if (legacy.some(selection => !selection)) {
        return { requestId: input.requestId, status: "access_changed", text: "Selecția precedentă nu mai poate fi verificată.", sources: [] };
      }
      const legacySelections = legacy.slice(0, 2).flatMap(selection => selection ? [{ ids: selection.ids, facet: selection.facet }] : []);
      const { reply, evidence, fromModel } = await semantic.ask(input, {
        ...context, current, activeUntil, previous: previous || undefined, legacySelections,
        presentation: await this.semanticPresentation(input.question, preferences, principal.userId),
      }, profile);
      if (reply.result) {
        const receipt = this.semanticReceipt(principal.userId, context.version, input.requestId, {
          question: semanticText(input.question, 600), reads: evidence,
        });
        if (!receipt) return { requestId: input.requestId, status: "incomplete", text: "Analiza nu a putut fi legată de sursele verificate.", sources: [] };
        if (fromModel) onModelReply?.();
        return { ...reply, semanticReceipt: receipt, operationalProof: this.semanticProof(receipt) };
      }
      if (fromModel) onModelReply?.();
      return reply;
    }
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
        const savedCapsule = input.savedConversations && input.revalidation
          ? this.makeSavedCapsule(principal.userId, context.version, reply, proof, selectionCandidates ?? []) : undefined;
        return { ...reply, operationalProof: proof + "." + signature, ...(operationalBasis ? { operationalBasis } : {}),
          ...(operationalSelections?.length ? { operationalSelections } : {}), ...(savedCapsule ? { savedCapsule } : {}) };
      }
      return reply;
    }
    return this.questions.ask(input, {
      ...context, stillAllowed: async () => !!await current(), activeUntil,
      useGreetingExamples: preferences ? async () => hasActiveHelpLocations(context.accessRevision) &&
        (await preferences.load(principal.userId))?.adaptedSuggestions !== false : undefined,
    }, profile, onModelReply);
  }

  private async semanticPresentation(question: string, preferences: AiHelpPreferencesStore | undefined, userId: string) {
    const stored = await preferences?.load(userId);
    const { detail, style, practicalRecommendations } = { ...aiHelpDefaultPreferences, ...stored, ...splitAiHelpFormat(question).format };
    return { detail, style, practicalRecommendations };
  }

  private makeSavedCapsule(owner: string, version: string, reply: AiHelpReply, proof: string,
    candidates: readonly OperationalTaskSelection[]) {
    const result = reply.result;
    const codec = this.saved?.proof;
    if (!codec || reply.status !== "answered" || !result?.presentation || result.narrative ||
        !["attention", "tasks", "workload"].includes(result.filters.view)) return;
    const selected = reply.operationalSelection && this.readSelection(reply.operationalSelection, owner, version);
    if (reply.operationalSelection && !selected) return;
    const selection = selected ? { facet: selected.facet, ids: [...selected.ids] } : undefined;
    const selections = selection ? [selection] : candidates.slice(0, 4).map(candidate => ({ facet: candidate.facet, ids: [...candidate.ids] }));
    const question = selection ? "Analiza selecției de taskuri" : result.filters.view === "attention" ? "Priorități operaționale"
      : result.filters.view === "workload" ? "Situația Workload" : "Taskuri și termene";
    return codec.seal(owner, { version: 1, issuedAt: new Date().toISOString(), contextVersion: version,
      requestId: reply.requestId, question, text: reply.text, result, objective: reply.operationalObjective,
      proof, selection, selections });
  }

  async savedIdentity(principal: AuthPrincipal, token: string, expected?: string) {
    const current = await this.auth.verify(token);
    if (!current || current.userId !== principal.userId) throw new UnauthorizedException();
    const context = await this.context(current, true);
    if (expected !== undefined && expected !== context.version) throw new ConflictException({
      error: "ai_help_saved_access_changed", message: "Accesul s-a schimbat în timpul verificării. Redeschide conversația.",
    });
    return { current, version: context.version, reports: context.reports };
  }

  async verifySavedTurns(principal: AuthPrincipal, token: string, capsules: readonly string[], reopen: boolean) {
    const codec = this.saved?.proof;
    const reader = this.operationalQuestions;
    const unavailable = () => new ServiceUnavailableException({
      error: "ai_help_saved_verification_unavailable", message: "Verificarea conversației este indisponibilă momentan.",
    });
    if (!codec || !reader) throw unavailable();
    const { current, version, reports } = await this.savedIdentity(principal, token);
    const started = Date.now();
    const checkedAt = new Date(started).toISOString();
    const withheld = { access: 0, changed: 0, unverified: 0 };
    const turns: AiHelpSavedOpen["turns"] = [];
    const seen = new Set<string>();
    for (const capsule of capsules) {
      if (Date.now() - started > 6_000) throw unavailable();
      const snapshot = codec.open(principal.userId, capsule);
      if (!snapshot || seen.has(snapshot.requestId) || !reopen &&
          !(Date.parse(snapshot.issuedAt) <= started && started - Date.parse(snapshot.issuedAt) <= 3_600_000)) {
        withheld.unverified++;
        continue;
      }
      seen.add(snapshot.requestId);
      if (snapshot.contextVersion !== version) { withheld.access++; continue; }
      const { result, requestId, proof } = snapshot;
      try {
        const fresh = await reader.currentProof(current, { id: requestId, filters: result.filters,
          asOf: result.asOf, periodAsOf: result.periodAsOf, proof }, reports, snapshot.selection);
        if (!fresh) { withheld.unverified++; continue; }
        if (fresh !== proof) { withheld.changed++; continue; }
      } catch (error) {
        if (!(error instanceof OperationalReadError)) throw unavailable();
        if (error.reason === "unavailable") withheld.access++; else withheld.unverified++;
        continue;
      }
      if (reopen) turns.push({ question: snapshot.question, reply: this.reopenSavedTurn(principal.userId, snapshot, checkedAt) });
    }
    if (Date.now() - started > 6_000) throw unavailable();
    await this.savedIdentity(principal, token, version);
    return { version, turns, withheld };
  }

  private reopenSavedTurn(owner: string, snapshot: AiHelpSavedSnapshot, checkedAt: string): AiHelpReply {
    const { requestId, contextVersion, result, text, objective, proof } = snapshot;
    const selection = snapshot.selection && this.issueSelection(owner, contextVersion, checkedAt, snapshot.selection);
    const signature = this.sign(owner, contextVersion, { ...result, id: requestId, selection, checkedAt }, proof);
    const savedCapsule = this.saved!.proof!.seal(owner, { ...snapshot, issuedAt: checkedAt });
    const selections = selection ? [selection] : snapshot.selections.map(item => this.issueSelection(owner, contextVersion, checkedAt, item));
    return { requestId, status: "answered", text, result, sources: [], operationalCheckedAt: checkedAt,
      operationalProof: proof + "." + signature, operationalObjective: objective,
      ...(selections.length ? { operationalSelections: selections } : {}),
      ...(selection ? { operationalSelection: selection } : {}), ...(savedCapsule ? { savedCapsule } : {}) };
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
      ...(result.checkedAt ? [result.checkedAt, result.selection] : []),
    ])).digest("hex");
  }

  private semanticSignature(userId: string, version: string, body: string) {
    return createHmac("sha256", this.receiptKey).update(JSON.stringify([
      "barrels-ai-semantic-v3", userId, version, body,
    ])).digest("hex");
  }

  private semanticReceipt(userId: string, version: string, id: string, context: SemanticContext) {
    const body = Buffer.from(JSON.stringify({ id, at: Date.now(), ...context })).toString("base64url");
    if (body.length > 7_900) return;
    return body + "." + this.semanticSignature(userId, version, body);
  }

  private readSemantic(receipt: string, userId: string, version: string) {
    const [body, signature] = receipt.split(".");
    if (!body || !signature || !/^[a-f0-9]{64}$/.test(signature)) return;
    if (!timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(this.semanticSignature(userId, version, body), "hex"))) return;
    try {
      const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SemanticContext & { id: string; at: number };
      const age = Date.now() - parsed.at;
      if (!(age >= 0 && age <= semanticReceiptLifetimeMs) || !parsed.reads.length || parsed.reads.length > 4) return;
      return parsed;
    } catch { return; }
  }

  private semanticProof(receipt: string) {
    const digest = createHash("sha256").update(receipt).digest("hex");
    return digest + "." + receipt.split(".")[1];
  }

  async revalidate(input: AiHelpRevalidation, principal: AuthPrincipal, token: string) {
    if (!this.operationalQuestions || !input.results.length) return { visible: [] };
    const context = await this.context(principal, true);
    if (context.version !== input.contextVersion) return { visible: [] };
    const now = Date.now();
    const candidates = input.results.filter(result => {
      if (result.semanticReceipt) return false;
      const [proof, signature] = result.proof.split(".") as [string, string];
      if (result.checkedAt && !this.saved?.proof) return false;
      const issued = Date.parse(result.checkedAt ?? result.asOf);
      if (issued < Date.parse(result.asOf) || issued > now || now - issued > 3_600_000) return false;
      return timingSafeEqual(Buffer.from(signature,"hex"), Buffer.from(this.sign(principal.userId, context.version, result, proof),"hex"));
    });
    const unavailable = () => new ServiceUnavailableException({ error: "ai_help_revalidation_unavailable" });
    const visible: string[] = [];
    const semanticResults = input.results.filter(result => result.semanticReceipt);
    const semantic = this.semanticQuestions;
    if (semanticResults.length && semantic && await semantic.available(this.profile(), principal.userId)) {
      for (const result of semanticResults) {
        if (Date.now() - now > 4_000) throw unavailable();
        const receipt = result.semanticReceipt!;
        const claims = this.readSemantic(receipt, principal.userId, context.version);
        if (!claims || claims.id !== result.id || result.proof !== this.semanticProof(receipt)) continue;
        try {
          if (await semantic.verified(claims.reads, principal, context.reports)) visible.push(result.id);
        } catch { throw unavailable(); }
        if (Date.now() - now > 4_000) throw unavailable();
      }
    }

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
