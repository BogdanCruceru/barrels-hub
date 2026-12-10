import { Module } from "@nestjs/common";
import { reportBrandProvider } from "./report-branding";
import { AuthModule } from "../auth/auth.module";
import { ReportingController } from "./reporting.controller";
import { ReportingRepository } from "./reporting.repository";
import { ReportingService } from "./reporting.service";
import { ReportingXlsxService } from "./reporting-xlsx.service";
import { RequestReportingController } from "./request-reporting.controller";
import { RequestReportingRepository } from "./request-reporting.repository";
import { RequestReportingService } from "./request-reporting.service";
import { RequestReportingXlsxService } from "./request-reporting-xlsx.service";

@Module({
  controllers: [ReportingController, RequestReportingController],
  imports: [AuthModule],
  exports: [ReportingService, RequestReportingService],
  providers: [
    reportBrandProvider,
    ReportingRepository,
    ReportingService,
    ReportingXlsxService,
    RequestReportingRepository,
    RequestReportingService,
    RequestReportingXlsxService,
  ],
})
export class ReportingModule {}
