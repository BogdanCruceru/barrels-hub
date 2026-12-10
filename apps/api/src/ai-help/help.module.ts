import { Module } from "@nestjs/common";
import { AttachmentsModule } from "../attachments/attachments.module";
import { AuthModule } from "../auth/auth.module";
import { AuthorizationModule } from "../authorization/authorization.module";
import { DatabaseModule } from "../database/database.module";
import { DatabaseService } from "../database/database.service";
import { WindowsHelpTransport } from "./help-bridge";
import { HelpBudget } from "./help-budget";
import { AiHelpController } from "./help.controller";
import { HelpQuestions } from "./help-questions";
import { AiHelpService } from "./help.service";

@Module({
  imports: [AuthModule, AuthorizationModule, DatabaseModule, AttachmentsModule],
  controllers: [AiHelpController],
  providers: [
    AiHelpService,
    { provide: HelpBudget, inject: [DatabaseService], useFactory: (database: DatabaseService) => new HelpBudget(database) },
    { provide: HelpQuestions, inject: [HelpBudget], useFactory: (budget: HelpBudget) => new HelpQuestions(budget, new WindowsHelpTransport()) },
  ],
})
export class AiHelpModule {}
