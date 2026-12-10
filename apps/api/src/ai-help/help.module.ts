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
import { WindowsHelpTransport } from "./help-bridge";
import { HelpBudget } from "./help-budget";
import { AiHelpController } from "./help.controller";
import { HelpQuestions } from "./help-questions";
import { AiHelpService } from "./help.service";

@Module({
  imports: [AuthModule, AuthorizationModule, DatabaseModule, AttachmentsModule, WorkRequestsModule, ReportingModule],
  controllers: [AiHelpController],
  providers: [
    AiHelpService, OperationalData, OperationalQuestions, OperationalReporting, WindowsHelpTransport,
    { provide: HelpBudget, inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new HelpBudget(database, phaseThreeLocal(process.env) ? 3 : 2) },
    { provide: HelpQuestions, inject: [HelpBudget, WindowsHelpTransport],
      useFactory: (budget: HelpBudget, transport: WindowsHelpTransport) => new HelpQuestions(budget, transport) },
  ],
})
export class AiHelpModule {}
