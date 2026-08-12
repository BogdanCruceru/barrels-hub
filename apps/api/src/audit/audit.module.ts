import { Global, Module } from "@nestjs/common";
import { AuditService, OutboxService } from "./audit.service";

@Global()
@Module({
  exports: [AuditService, OutboxService],
  providers: [AuditService, OutboxService],
})
export class AuditModule {}
