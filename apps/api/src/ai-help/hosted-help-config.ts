import { readFileSync } from "node:fs";
import { assertApprovedProductionCa } from "./hosted-help-ca";

export interface HostedHelpBinding {
  database: string;
  instance: string;
  clientProduction?: true;
  commercial?: true;
}

export interface HostedHelpConfig extends HostedHelpBinding {
  ledgerUrl: string;
  ledgerTlsCa?: Buffer;
  apiKey: string;
  project: string;
  organization: string;
}

const clientDatabaseProject = "hvpvodjhmmqklrgshwsw";
const clientInstance = "client-" + clientDatabaseProject;
const clientProject = "a8c01a79-56d9-4e44-a50b-b9f5d406b381";
const clientEnvironment = "864f7470-3b98-467a-9f60-e0042c87df99";
const clientService = "c0e77764-8416-4994-8c87-d42384cc60f8";
const clientDatabaseHost = "db." + clientDatabaseProject + ".supabase.co";
export const clientDisclosurePolicy = "client-production-operational-bands-v1";

function usesClientDatabase(url: URL) {
  return url.hostname === clientDatabaseHost || decodeURIComponent(url.username).endsWith("." + clientDatabaseProject);
}

function clientProductionScope(env: NodeJS.ProcessEnv, binding: HostedHelpBinding, app: URL, ledger: URL) {
  if (binding.database !== "postgres" || binding.instance !== clientInstance || env.RAILWAY_PROJECT_ID !== clientProject ||
      env.RAILWAY_ENVIRONMENT_ID !== clientEnvironment || env.RAILWAY_SERVICE_ID !== clientService ||
      env.AI_HELP_OPENAI_PROJECT !== "proj_Z8M0w2gOJTySmnsl2IsA485X" ||
      env.AI_HELP_OPENAI_ORGANIZATION !== "org-PoaPJV9I9P65dZ6W3Lri8w23" ||
      env.AI_HELP_CLIENT_DISCLOSURE_POLICY !== clientDisclosurePolicy ||
      env.NODE_TLS_REJECT_UNAUTHORIZED === "0" || (ledger.port || "5432") !== "5432" ||
      ledger.searchParams.get("sslmode") !== "verify-full" || [...ledger.searchParams].length !== 1) return false;

  const [appTlsMode, ...duplicateModes] = app.searchParams.getAll("sslmode");
  const [appRoot, ...duplicateRoots] = app.searchParams.getAll("sslrootcert");
  if (appTlsMode !== "verify-full" || duplicateModes.length || duplicateRoots.length ||
      !/^\/tmp\/barrels-client-ca\.[A-Za-z0-9]{6}$/.test(appRoot ?? "") ||
      [...app.searchParams.keys()].some(key => !["sslmode", "sslrootcert", "connect_timeout", "application_name"].includes(key))) return false;

  if (ledger.hostname === "aws-0-eu-central-1.pooler.supabase.com") {
    return decodeURIComponent(app.username) === "postgres." + clientDatabaseProject &&
      decodeURIComponent(ledger.username) === "ai_help_runtime." + clientDatabaseProject;
  }
  return ledger.hostname === clientDatabaseHost &&
    decodeURIComponent(app.username) === "postgres" && decodeURIComponent(ledger.username) === "ai_help_runtime";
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

function boundDatabase(url: URL, role: string) {
  return ["postgres:", "postgresql:"].includes(url.protocol) &&
    url.hostname === databaseHost && (url.port || "5432") === "5432" && url.pathname === "/" + database &&
    decodeURIComponent(url.username) === role + "." + databaseProject && !!url.password && !url.hash;
}

function commercialConfig(env: NodeJS.ProcessEnv): HostedHelpConfig | null {
  if (env.COMMERCIAL_STARTUP_MODE !== "verify-legacy-v24" || env.AI_HELP_COMMERCIAL_DISCLOSURE_POLICY !== commercialDisclosurePolicy ||
      env.RAILWAY_PROJECT_ID !== railwayProject || env.RAILWAY_ENVIRONMENT_ID !== railwayEnvironment ||
      env.RAILWAY_SERVICE_ID !== railwayService || env.AI_HELP_HOSTED_ENVIRONMENT_ID !== railwayEnvironment ||
      env.AI_HELP_HOSTED_DATABASE !== database || env.AI_HELP_HOSTED_INSTANCE !== instance ||
      env.AI_HELP_OPENAI_PROJECT !== project || env.AI_HELP_OPENAI_ORGANIZATION !== organization ||
      env.DATABASE_TLS_MODE !== "verify-full" || env.NODE_TLS_REJECT_UNAUTHORIZED === "0") return null;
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

export function hostedHelpConfig(env: NodeJS.ProcessEnv, platform = process.platform): HostedHelpConfig | null {
  const devTest = env.AI_HELP_HOSTED_DEVTEST === "true";
  const clientProduction = env.AI_HELP_HOSTED_CLIENT_PRODUCTION === "true";
  const commercial = env.AI_HELP_HOSTED_COMMERCIAL === "true";
  if (platform !== "linux" || env.NODE_ENV !== "production" || env.DATA_STORE !== "postgres" ||
      Number(devTest) + Number(clientProduction) + Number(commercial) !== 1 || env.API_SCHEMA_POLICY !== "verify") return null;
  if (commercial) return commercialConfig(env);
  const { AI_HELP_HOSTED_ENVIRONMENT_ID: environment, RAILWAY_ENVIRONMENT_ID: runtimeEnvironment,
    AI_HELP_HOSTED_DATABASE: database, AI_HELP_HOSTED_INSTANCE: instance,
    AI_HELP_LEDGER_DATABASE_URL: ledgerUrl, AI_HELP_OPENAI_API_KEY: apiKey, AI_HELP_OPENAI_PROJECT: project,
    AI_HELP_OPENAI_ORGANIZATION: organization } = env;
  if (!environment || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(environment) || environment !== runtimeEnvironment ||
      !database || !/^[a-z][a-z0-9_]{0,62}$/.test(database) ||
      !instance || !/^[a-z0-9_-]{20,96}$/.test(instance) ||
      !ledgerUrl || !apiKey || !/^sk-(?!admin-)[A-Za-z0-9_-]{16,512}$/.test(apiKey) ||
      !project || !/^proj_[A-Za-z0-9_-]{8,100}$/.test(project) ||
      !organization || !/^org-[A-Za-z0-9_-]{8,100}$/.test(organization)) return null;
  try {
    const app = new URL(env.DATABASE_URL ?? "");
    const ledger = new URL(ledgerUrl);
    for (const url of [app, ledger]) {
      if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname ||
          decodeURIComponent(url.pathname) !== "/" + database ||
          [...url.searchParams.keys()].some(key => /^(?:host(?:addr)?|port|user|password|dbname|database|service|options)$/i.test(key))) return null;
    }
    if (app.hostname !== ledger.hostname || (app.port || "5432") !== (ledger.port || "5432") ||
        !ledger.username || !ledger.password || decodeURIComponent(app.username) === decodeURIComponent(ledger.username)) return null;
    if (clientProduction) {
      if (!clientProductionScope(env, { database, instance }, app, ledger)) return null;
      const ledgerTlsCa = readFileSync(app.searchParams.get("sslrootcert")!);
      assertApprovedProductionCa(ledgerTlsCa);
      // pg applies TLS query parameters after its options. Use the verified bytes
      // directly, with full peer and hostname verification in the dedicated pool.
      ledger.search = "";
      return { database, instance, ledgerUrl: ledger.toString(), ledgerTlsCa, apiKey, project, organization, clientProduction: true };
    } else if (env.RAILWAY_PROJECT_ID === clientProject || runtimeEnvironment === clientEnvironment ||
      env.RAILWAY_SERVICE_ID === clientService || instance === clientInstance || usesClientDatabase(app) || usesClientDatabase(ledger) ||
      env.RAILWAY_PROJECT_ID === railwayProject || runtimeEnvironment === railwayEnvironment ||
      env.RAILWAY_SERVICE_ID === railwayService || instance === "commercial-" + databaseProject ||
      [app, ledger].some(url => url.hostname === "db." + databaseProject + ".supabase.co" ||
        decodeURIComponent(url.username).endsWith("." + databaseProject))) {
      return null;
    }
  } catch { return null; }
  return { database, instance, ledgerUrl, apiKey, project, organization };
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
