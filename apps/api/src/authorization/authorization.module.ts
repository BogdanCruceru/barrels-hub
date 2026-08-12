import { Global, Module } from "@nestjs/common";
import { AuthorizationService } from "./authorization.service";

@Global()
@Module({
  exports: [AuthorizationService],
  providers: [AuthorizationService],
})
export class AuthorizationModule {}
