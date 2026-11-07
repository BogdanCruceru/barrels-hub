import { X509Certificate } from "node:crypto";
import { isIP } from "node:net";
import type { ConfigService } from "@nestjs/config";
import type { PoolConfig } from "pg";

/** Explicit opt-in preserves other installations; invalid or ambiguous TLS configuration fails closed. */
export function postgresTlsOptions(config: ConfigService, connectionString: string): Pick<PoolConfig, "ssl"> {
  const mode = config.get<string>("DATABASE_TLS_MODE");
  if (mode === undefined) return {};
  if (mode !== "verify-full") throw new Error("DATABASE_TLS_MODE_INVALID");
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") throw new Error("DATABASE_TLS_UNSAFE_PROCESS_CONFIGURATION");
  let url: URL;
  try { url = new URL(connectionString); } catch { throw new Error("DATABASE_TLS_URL_INVALID"); }
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname || isIP(url.hostname) || url.hostname.includes(":") || url.hash)
    throw new Error("DATABASE_TLS_URL_INVALID");
  // pg-connection-string can override programmatic TLS and host settings from
  // URL parameters. The Commercial URL needs none, so reject all of them.
  if (url.search) throw new Error("DATABASE_TLS_URL_SSL_CONFLICT");
  const ca = config.get<string>("DATABASE_TLS_CA_PEM");
  if (!ca) throw new Error("DATABASE_TLS_CA_REQUIRED");
  let cert: X509Certificate;
  try { cert = new X509Certificate(ca); } catch { throw new Error("DATABASE_TLS_CA_INVALID"); }
  if (!cert.ca || Date.parse(cert.validFrom) > Date.now() || Date.parse(cert.validTo) < Date.now())
    throw new Error("DATABASE_TLS_CA_INVALID");
  return { ssl: { ca, rejectUnauthorized: true } };
}
