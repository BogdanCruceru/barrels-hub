import { ConfigService } from "@nestjs/config";

export type ReportBrandProfile = "barrel-hub" | "report-track";
export const REPORT_BRAND_PROFILE = Symbol("REPORT_BRAND_PROFILE");

export function resolveReportBrandProfile(value?: unknown): ReportBrandProfile {
  if (value === undefined) return "barrel-hub";
  if (value === "barrel-hub" || value === "report-track") return value;
  throw new Error("Invalid BRAND_PROFILE: expected barrel-hub or report-track.");
}

// Eager provider construction rejects invalid configuration before Nest invokes
// database/worker lifecycle hooks. This value is consumed only by XLSX naming.
export const reportBrandProvider = {
  provide: REPORT_BRAND_PROFILE,
  inject: [ConfigService],
  useFactory: (config: ConfigService): ReportBrandProfile =>
    resolveReportBrandProfile(config.get("BRAND_PROFILE")),
};
