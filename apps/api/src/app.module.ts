import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { AdminOrganizationModule } from "./admin-organization/admin-organization.module";
import { AdminUserMembershipsModule } from "./admin-user-memberships/admin-user-memberships.module";
import { AdminUserManagementScopesModule } from "./admin-user-management-scopes/admin-user-management-scopes.module";
import { AdminUsersModule } from "./admin-users/admin-users.module";
import { AiHelpModule } from "./ai-help/help.module";
import { AttachmentsModule } from "./attachments/attachments.module";
import { AuditModule } from "./audit/audit.module";
import { AuthModule } from "./auth/auth.module";
import { AuthorizationModule } from "./authorization/authorization.module";
import { DatabaseModule } from "./database/database.module";
import { HealthController } from "./health.controller";
import { OrganizationModule } from "./organization/organization.module";
import { PushModule } from "./push/push.module";
import { ReportingModule } from "./reporting/reporting.module";
import { WorkRequestsModule } from "./work-requests/work-requests.module";

@Module({
  controllers: [HealthController],
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    AdminUserMembershipsModule,
    AdminUserManagementScopesModule,
    AdminOrganizationModule,
    AttachmentsModule,
    AdminUsersModule,
    AiHelpModule,
    AuditModule,
    AuthModule,
    AuthorizationModule,
    OrganizationModule,
    PushModule,
    ReportingModule,
    WorkRequestsModule,
  ],
})
export class AppModule {}
