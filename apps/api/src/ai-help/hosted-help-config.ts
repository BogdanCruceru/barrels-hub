export interface HostedHelpBinding {
  database: string;
  instance: string;
  clientProduction?: true;
}

export interface HostedHelpConfig extends HostedHelpBinding {
  ledgerUrl: string;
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

  // The pinned pg driver verifies the host in both modes with its native TLS semantics.
  const [appTlsMode, ...duplicateModes] = app.searchParams.getAll("sslmode");
  if (appTlsMode !== "verify-full" && appTlsMode !== "require" || duplicateModes.length ||
      [...app.searchParams.keys()].some(key => !["sslmode", "connect_timeout", "application_name"].includes(key))) return false;

  if (ledger.hostname === "aws-0-eu-central-1.pooler.supabase.com") {
    return decodeURIComponent(app.username) === "postgres." + clientDatabaseProject &&
      decodeURIComponent(ledger.username) === "ai_help_runtime." + clientDatabaseProject;
  }
  return ledger.hostname === clientDatabaseHost &&
    decodeURIComponent(app.username) === "postgres" && decodeURIComponent(ledger.username) === "ai_help_runtime";
}

export function hostedHelpConfig(env: NodeJS.ProcessEnv, platform = process.platform): HostedHelpConfig | null {
  const devTest = env.AI_HELP_HOSTED_DEVTEST === "true";
  const clientProduction = env.AI_HELP_HOSTED_CLIENT_PRODUCTION === "true";
  if (platform !== "linux" || env.NODE_ENV !== "production" || env.DATA_STORE !== "postgres" ||
      devTest === clientProduction || env.API_SCHEMA_POLICY !== "verify") return null;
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
    } else if (env.RAILWAY_PROJECT_ID === clientProject || runtimeEnvironment === clientEnvironment ||
      env.RAILWAY_SERVICE_ID === clientService || instance === clientInstance || usesClientDatabase(app) || usesClientDatabase(ledger)) {
      return null;
    }
  } catch { return null; }
  return { database, instance, ledgerUrl, apiKey, project, organization, ...(clientProduction ? { clientProduction: true } : {}) };
}
