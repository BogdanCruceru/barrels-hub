import type { AiHelpCatalog, AiHelpQuestion, AiHelpReply, AiHelpScreen, AuthPrincipal } from "@barrels/contracts";
import { Injectable, Optional, UnauthorizedException } from "@nestjs/common";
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
import { HelpQuestions } from "./help-questions";
import { OperationalQuestions } from "./operational-questions";
import { isOperationalQuestion } from "./operational-provider";

@Injectable()
export class AiHelpService {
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
    return localAiHelpEligible(process.env) && this.database.enabled ? configuredHelpProfile(process.env) : null;
  }

  private operational(requested: boolean) {
    return requested && this.budget.phase === 3 && !!this.operationalQuestions && !!this.profile();
  }

  async catalog(principal: AuthPrincipal, screen: AiHelpScreen, requested = false): Promise<AiHelpCatalog> {
    const operational = this.operational(requested);
    const { guides, version, reports, capabilities } = await this.context(principal, operational);
    const profile = this.profile();
    const generationEnabled = profile ? await this.budget.enabled(profile).catch(() => false) : false;
    return {
      screen, version: guideVersion, contextVersion: version, generationEnabled,
      ...(operational ? { operational: { reports, suggestions: operationalSuggestions(capabilities) } } : {}),
      suggestions: guideSuggestions(guides, screen),
      guides: guides.map(guideView),
    };
  }

  async ask(input: AiHelpQuestion, principal: AuthPrincipal, token: string): Promise<AiHelpReply> {
    const operational = this.operational(input.operational === true);
    const context = await this.context(principal, operational);
    const current = async () => {
      try {
        const authenticated = await this.auth.verify(token);
        return authenticated && (await this.context(authenticated, operational)).version === context.version ? authenticated : null;
      } catch { return null; }
    };
    if (operational && isOperationalQuestion(input)) {
      return this.operationalQuestions!.ask(input, { ...context, current }, this.profile());
    }
    return this.questions.ask(input, { ...context, stillAllowed: async () => !!await current() }, this.profile());
  }
}
