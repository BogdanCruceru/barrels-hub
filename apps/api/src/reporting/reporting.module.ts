import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { ReportingController } from "./reporting.controller";
import { ReportingRepository } from "./reporting.repository";
import { ReportingService } from "./reporting.service";
import { ReportingXlsxService } from "./reporting-xlsx.service";

@Module({
  controllers: [ReportingController],
  imports: [AuthModule],
  providers: [ReportingRepository, ReportingService, ReportingXlsxService],
})
export class ReportingModule {}
