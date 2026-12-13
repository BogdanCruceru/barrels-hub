import { createHash, X509Certificate } from "node:crypto";

const caSha256 = "700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7";

export function assertApprovedProductionCa(bytes: Buffer): void {
  if (createHash("sha256").update(bytes).digest("hex") !== caSha256) throw new Error("AI_HELP_APPROVED_CA_REQUIRED");
  const certificate = new X509Certificate(bytes);
  if (!certificate.ca || Date.parse(certificate.validFrom) > Date.now() || Date.parse(certificate.validTo) < Date.now()) {
    throw new Error("AI_HELP_APPROVED_CA_REQUIRED");
  }
}
