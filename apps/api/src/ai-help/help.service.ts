import type { AiHelpCatalog, AiHelpQuestion, AiHelpReply, AiHelpScreen, AuthPrincipal } from "@barrels/contracts";
import { Injectable } from "@nestjs/common";
import { AttachmentsConfig } from "../attachments/attachments.config";
import { AuthService } from "../auth/auth.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { writesEnabled } from "../communications/communication-access";
import { DatabaseService } from "../database/database.service";
import { HelpBudget } from "./help-budget";
import {
  availableGuides, guideSuggestions, guideVersion, guideView, helpContextVersion, type HelpCapability,
} from "./help-guides";
import { configuredHelpProfile, localAiHelpEligible } from "./help-provider";
import { HelpQuestions } from "./help-questions";

@Injectable()
export class AiHelpService {
  constructor(
    private readonly auth: AuthService,
    private readonly authorization: AuthorizationService,
    private readonly database: DatabaseService,
    private readonly attachments: AttachmentsConfig,
    private readonly budget: HelpBudget,
    private readonly questions: HelpQuestions,
  ) {}

  private context(principal: AuthPrincipal) {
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
    return {
      version: helpContextVersion(principal.userId, principal.roles, principal.locationIds, capabilities),
      guides: availableGuides(capabilities),
      capabilities,
      userId: principal.userId,
    };
  }

  private profile() {
    return localAiHelpEligible(process.env) && this.database.enabled ? configuredHelpProfile(process.env) : null;
  }

  async catalog(principal: AuthPrincipal, screen: AiHelpScreen): Promise<AiHelpCatalog> {
    const { guides, version } = this.context(principal);
    const profile = this.profile();
    const generationEnabled = profile ? await this.budget.enabled(profile).catch(() => false) : false;
    return {
      screen, version: guideVersion, contextVersion: version, generationEnabled,
      suggestions: guideSuggestions(guides, screen),
      guides: guides.map(guideView),
    };
  }

  ask(input: AiHelpQuestion, principal: AuthPrincipal, token: string): Promise<AiHelpReply> {
    const context = this.context(principal);
    return this.questions.ask(input, {
      ...context,
      stillAllowed: async () => {
        try {
          const current = await this.auth.verify(token);
          return !!current && this.context(current).version === context.version;
        } catch { return false; }
      },
    }, this.profile());
  }
}
