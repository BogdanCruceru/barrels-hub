import { Module } from "@nestjs/common";
import { AttachmentsModule } from "../attachments/attachments.module";
import { AuthModule } from "../auth/auth.module";
import { AuthorizationModule } from "../authorization/authorization.module";
import { DatabaseModule } from "../database/database.module";
import { DatabaseService } from "../database/database.service";
import { WorkRequestsModule } from "../work-requests/work-requests.module";
import { ReportingModule } from "../reporting/reporting.module";
import { OperationalReporting } from "./operational-reporting";
import { phaseThreeLocal } from "./operational-limits";
import { OperationalData } from "./operational-data";
import { OperationalQuestions } from "./operational-questions";
import { SemanticQuestions } from "./semantic-questions";
import { SemanticReads } from "./semantic-reads";
import { AI_HELP_TRANSPORT, WindowsHelpTransport, type AiHelpTransport } from "./help-bridge";
import { clientDisclosurePolicy, commercialDisclosurePolicy } from "./hosted-help-config";
import { HostedHelpLedger } from "./hosted-help-ledger";
import { HostedHelpTransport } from "./hosted-help-transport";
import { AI_HELP_HOSTED_SYNTHETIC_EVIDENCE, HostedSyntheticEvidence, hostedSyntheticScope } from "./hosted-synthetic-evidence";
import { AI_HELP_SEMANTIC_QUALIFICATION, HostedSemanticQualification } from "./hosted-semantic-qualification";
import { HelpBudget } from "./help-budget";
import { AiHelpController } from "./help.controller";
import { HelpQuestions } from "./help-questions";
import { AiHelpService } from "./help.service";
import { AiHelpAnalyticsController } from "./help-analytics.controller";
import { AiHelpQuality } from "./help-quality";
import { AiHelpSavedController } from "./help-saved.controller";
import { AiHelpSavedStore, savedConversationConfig } from "./help-saved-store";
import { AiHelpPreferencesStore, assistantPreferencesConfig } from "./help-preferences-store";

@Module({
  imports: [AuthModule, AuthorizationModule, DatabaseModule, AttachmentsModule, WorkRequestsModule, ReportingModule],
  controllers: [AiHelpController, AiHelpAnalyticsController, AiHelpSavedController],
  providers: [
    AiHelpService, OperationalData, OperationalQuestions, OperationalReporting, HostedHelpLedger, SemanticQuestions, SemanticReads,
    { provide: AiHelpSavedStore, inject: [HostedHelpLedger], useFactory: (ledger: HostedHelpLedger) =>
      new AiHelpSavedStore(savedConversationConfig(process.env, ledger.config)) },
    { provide: AiHelpPreferencesStore, inject: [HostedHelpLedger], useFactory: (ledger: HostedHelpLedger) =>
      new AiHelpPreferencesStore(assistantPreferencesConfig(process.env, ledger.config)) },
    { provide: AiHelpQuality, inject: [HostedHelpLedger], useFactory: (ledger: HostedHelpLedger) =>
      new AiHelpQuality(process.env.AI_HELP_V11_QUALITY_ENABLED === "true" ? ledger.config : null, process.env.JWT_SECRET) },
    { provide: AI_HELP_HOSTED_SYNTHETIC_EVIDENCE, inject: [HostedHelpLedger], useFactory: (ledger: HostedHelpLedger) => {
      const config = ledger.config;
      const approved = config?.clientProduction ? clientDisclosurePolicy : config?.commercial ? commercialDisclosurePolicy : undefined;
      return new HostedSyntheticEvidence(!!approved || hostedSyntheticScope(config ?? undefined, process.env), undefined, approved);
    } },
    { provide: AI_HELP_SEMANTIC_QUALIFICATION, inject: [HostedHelpLedger], useFactory: (ledger: HostedHelpLedger) =>
      HostedSemanticQualification.from(ledger.config, process.env) },
    { provide: AI_HELP_TRANSPORT, inject: [HostedHelpLedger, AI_HELP_HOSTED_SYNTHETIC_EVIDENCE, AI_HELP_SEMANTIC_QUALIFICATION],
      useFactory: (ledger: HostedHelpLedger, evidence: HostedSyntheticEvidence, qualification: HostedSemanticQualification | null) => {
        const hosted = ledger.config;
        return hosted ? new HostedHelpTransport(hosted, undefined, evidence, qualification) : new WindowsHelpTransport();
      } },
    { provide: HelpBudget, inject: [DatabaseService, HostedHelpLedger, AI_HELP_SEMANTIC_QUALIFICATION],
      useFactory: (database: DatabaseService, ledger: HostedHelpLedger, qualification: HostedSemanticQualification | null) => ledger.config
        ? new HelpBudget(ledger, 3, ledger.config, qualification)
        : new HelpBudget(database, phaseThreeLocal(process.env) ? 3 : 2) },
    { provide: HelpQuestions, inject: [HelpBudget, AI_HELP_TRANSPORT],
      useFactory: (budget: HelpBudget, transport: AiHelpTransport) => new HelpQuestions(budget, transport) },
  ],
})
export class AiHelpModule {}
