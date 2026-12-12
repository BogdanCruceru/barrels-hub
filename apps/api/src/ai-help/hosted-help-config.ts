export interface HostedHelpBinding {
  database: string;
  instance: string;
}

export interface HostedHelpConfig extends HostedHelpBinding {
  ledgerUrl: string;
  apiKey: string;
  project: string;
  organization: string;
}

export function hostedHelpConfig(env: NodeJS.ProcessEnv, platform = process.platform): HostedHelpConfig | null {
  if (platform !== "linux" || env.NODE_ENV !== "production" || env.DATA_STORE !== "postgres" ||
      env.AI_HELP_HOSTED_DEVTEST !== "true" || env.API_SCHEMA_POLICY !== "verify") return null;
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
  } catch { return null; }
  return { database, instance, ledgerUrl, apiKey, project, organization };
}

export interface PrivateHelpConnection extends HostedHelpBinding {
  ledgerUrl: string;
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
