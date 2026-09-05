import { Global, Module } from "@nestjs/common";
import { AuthorizationService } from "./authorization.service";
import { TaskManagementScopeAuthorization } from "./task-management-scope.authorization";

@Global()
@Module({
  exports: [AuthorizationService, TaskManagementScopeAuthorization],
  providers: [AuthorizationService, TaskManagementScopeAuthorization],
})
export class AuthorizationModule {}
