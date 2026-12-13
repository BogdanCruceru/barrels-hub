import { assertApprovedProductionCa } from "../database/migration-connection";

export interface HostedHelpBinding {
  database: string;
  instance: string;
  commercial?: true;
  clientProduction?: true;
}

export interface HostedHelpConfig extends HostedHelpBinding {
  ledgerUrl: string;
  ledgerTlsCa: Buffer;
  apiKey: string;
  project: string;
  organization: string;
}

const database = "postgres";
const databaseProject = "iejwixsxkesqyfrwscdr";
const instance = "commercial-" + databaseProject;
const railwayProject = "e46cb947-e96d-4fbe-8812-cefb98b64425";
const railwayEnvironment = "05f0f479-ad4a-4594-a747-465f008784bb";
const railwayService = "bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d";
const databaseHost = "aws-0-eu-central-1.pooler.supabase.com";
const project = "proj_EtIFDxHFrgxu0ClK1FIJ8zbn";
const organization = "org-PoaPJV9I9P65dZ6W3Lri8w23";
export const commercialDisclosurePolicy = "commercial-operational-bands-v1";
export const commercialSemanticDataPolicy = "commercial-operational-v1";

function boundDatabase(url: URL, role: string) {
  return ["postgres:", "postgresql:"].includes(url.protocol) &&
    url.hostname === databaseHost && (url.port || "5432") === "5432" && url.pathname === "/" + database &&
    decodeURIComponent(url.username) === role + "." + databaseProject && !!url.password && !url.hash;
}

function hasCommercialIdentity(env: NodeJS.ProcessEnv, platform: NodeJS.Platform) {
  return platform === "linux" && env.NODE_ENV === "production" && env.DATA_STORE === "postgres" &&
      env.API_SCHEMA_POLICY === "verify" && env.COMMERCIAL_STARTUP_MODE === "verify-legacy-v24" &&
    env.AI_HELP_HOSTED_COMMERCIAL === "true" && env.AI_HELP_HOSTED_CLIENT_PRODUCTION !== "true" &&
    env.AI_HELP_HOSTED_DEVTEST !== "true" && env.AI_HELP_COMMERCIAL_DISCLOSURE_POLICY === commercialDisclosurePolicy &&
    env.RAILWAY_PROJECT_ID === railwayProject && env.RAILWAY_ENVIRONMENT_ID === railwayEnvironment &&
    env.RAILWAY_SERVICE_ID === railwayService && env.AI_HELP_HOSTED_ENVIRONMENT_ID === railwayEnvironment &&
    env.AI_HELP_HOSTED_DATABASE === database && env.AI_HELP_HOSTED_INSTANCE === instance &&
    env.AI_HELP_OPENAI_PROJECT === project && env.AI_HELP_OPENAI_ORGANIZATION === organization &&
    env.DATABASE_TLS_MODE === "verify-full" && env.NODE_TLS_REJECT_UNAUTHORIZED !== "0";
}

export function hostedHelpConfig(env: NodeJS.ProcessEnv, platform = process.platform): HostedHelpConfig | null {
  if (!hasCommercialIdentity(env, platform)) return null;
  const { AI_HELP_LEDGER_DATABASE_URL: ledgerUrl, AI_HELP_OPENAI_API_KEY: apiKey, DATABASE_TLS_CA_PEM: ca } = env;
  if (!ledgerUrl || !apiKey || !/^sk-(?!admin-)[A-Za-z0-9_-]{16,512}$/.test(apiKey) || !ca) return null;
  try {
    const app = new URL(env.DATABASE_URL ?? "");
    const ledger = new URL(ledgerUrl);
    if (!boundDatabase(app, "postgres") || app.search || !boundDatabase(ledger, "ai_help_runtime") ||
        ledger.search !== "?sslmode=verify-full") return null;
    const ledgerTlsCa = Buffer.from(ca, "utf8");
    assertApprovedProductionCa(ledgerTlsCa);
    // Keep pg-connection-string from overriding the verified TLS options.
    ledger.search = "";
    return { database, instance, ledgerUrl: ledger.toString(), ledgerTlsCa, apiKey, project, organization, commercial: true };
  } catch { return null; }
}

export function commercialSemanticEnabled(config: HostedHelpConfig | null, env: NodeJS.ProcessEnv, platform: NodeJS.Platform) {
  if (!config?.commercial || config.clientProduction || config.database !== database || config.instance !== instance ||
      config.project !== project || config.organization !== organization || !hasCommercialIdentity(env, platform) ||
      env.AI_HELP_V3_ENABLED !== "true" || env.AI_HELP_V3_DATA_POLICY !== commercialSemanticDataPolicy) return false;
  try {
    const app = new URL(env.DATABASE_URL ?? "");
    const ledger = new URL(config.ledgerUrl);
    return boundDatabase(app, "postgres") && !app.search && boundDatabase(ledger, "ai_help_runtime") && !ledger.search;
  } catch { return false; }
}

export interface PrivateHelpConnection extends HostedHelpBinding {
  ledgerUrl: string;
  ledgerTlsCa?: Buffer;
  lab?: true;
}

/** Reuse the qualified disposable AI lab. This branch cannot select a hosted target. */
export function privateHelpLabConfig(env: NodeJS.ProcessEnv): PrivateHelpConnection | null {
  const instance = env.AI_HELP_SAVED_LAB_INSTANCE;
  const ledgerUrl = env.AI_HELP_SAVED_LAB_DATABASE_URL;
  if (env.AI_HELP_LOCAL_DEVTEST !== "true" || env.DATA_STORE !== "postgres" ||
      !instance || !/^[a-z0-9_-]{20,96}$/.test(instance) || !ledgerUrl) return null;
  try {
    const app = new URL(env.DATABASE_URL ?? "");
    const ledger = new URL(ledgerUrl);
    const database = decodeURIComponent(app.pathname.slice(1));
    if (![app, ledger].every(url => ["postgres:", "postgresql:"].includes(url.protocol) &&
        url.hostname === "127.0.0.1" && !url.search && !url.hash && !!url.username) ||
        ledger.pathname !== app.pathname || ledger.port !== app.port || ledger.username === app.username ||
        !/^aih_v12b_[a-z0-9_]*test[a-z0-9_]*$/.test(database)) return null;
    return { ledgerUrl, database, instance, lab: true };
  } catch { return null; }
}
