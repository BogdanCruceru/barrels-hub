import { createHash, X509Certificate } from "node:crypto";

export const caSha256 = "700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7";

export class ProductionConnectionError extends Error {
  constructor(readonly code: "V22_LEGACY_PROFILE_REQUIRED" | "V22_CONNECTION_OVERRIDE_REJECTED" | "V22_APPROVED_CA_REQUIRED" | "V22_EXPECTED_DATABASE_OWNER_REQUIRED") { super(code); }
}

/** Both accepted production baselines use the LEGACY profile and a separately pinned TLS connection. */
export function assertLegacyMigrationEnvironment(env: NodeJS.ProcessEnv): void {
  if (env.DATABASE_PROVIDER_PROFILE !== undefined) throw new ProductionConnectionError("V22_LEGACY_PROFILE_REQUIRED");
  if (env.NODE_TLS_REJECT_UNAUTHORIZED !== undefined || Object.keys(env).some(name => /^PG(?:HOST|PORT|USER|DATABASE|SERVICE|OPTIONS|SSL|PASS)/i.test(name))) {
    throw new ProductionConnectionError("V22_CONNECTION_OVERRIDE_REJECTED");
  }
}

export function assertApprovedProductionCa(bytes: Buffer): void {
  if (createHash("sha256").update(bytes).digest("hex") !== caSha256) throw new ProductionConnectionError("V22_APPROVED_CA_REQUIRED");
  const certificate = new X509Certificate(bytes);
  if (!certificate.ca || Date.parse(certificate.validFrom) > Date.now() || Date.parse(certificate.validTo) < Date.now()) {
    throw new ProductionConnectionError("V22_APPROVED_CA_REQUIRED");
  }
}

/** Supplied from the independently reviewed catalog inventory for the specific release. */
export function expectedDatabaseOwner(env: NodeJS.ProcessEnv): string {
  const owner = env.V22_EXPECTED_DATABASE_OWNER;
  if (!owner || !/^[a-z_][a-z0-9_$]{0,62}$/.test(owner)) {
    throw new ProductionConnectionError("V22_EXPECTED_DATABASE_OWNER_REQUIRED");
  }
  return owner;
}
