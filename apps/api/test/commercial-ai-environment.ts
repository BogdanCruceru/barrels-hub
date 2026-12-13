import { randomBytes, randomUUID } from "node:crypto";

export function commercialAiEnvironment(): NodeJS.ProcessEnv {
  const databaseProject = "iejwixsxkesqyfrwscdr";
  const host = "aws-0-eu-central-1.pooler.supabase.com";
  const environment = "05f0f479-ad4a-4594-a747-465f008784bb";
  return {
    NODE_ENV: "production", DATA_STORE: "postgres", API_SCHEMA_POLICY: "verify",
    COMMERCIAL_STARTUP_MODE: "verify-legacy-v24", DATABASE_TLS_MODE: "verify-full",
    DATABASE_TLS_CA_PEM: "Commercial test CA",
    AI_HELP_HOSTED_COMMERCIAL: "true", AI_HELP_COMMERCIAL_DISCLOSURE_POLICY: "commercial-operational-bands-v1",
    RAILWAY_PROJECT_ID: "e46cb947-e96d-4fbe-8812-cefb98b64425",
    RAILWAY_ENVIRONMENT_ID: environment, AI_HELP_HOSTED_ENVIRONMENT_ID: environment,
    RAILWAY_SERVICE_ID: "bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d",
    AI_HELP_HOSTED_DATABASE: "postgres", AI_HELP_HOSTED_INSTANCE: "commercial-" + databaseProject,
    DATABASE_URL: `postgresql://postgres.${databaseProject}:${randomUUID()}@${host}/postgres`,
    AI_HELP_LEDGER_DATABASE_URL: `postgresql://ai_help_runtime.${databaseProject}:${randomUUID()}@${host}/postgres?sslmode=verify-full`,
    AI_HELP_OPENAI_API_KEY: ["sk", "proj", randomBytes(24).toString("base64url")].join("-"),
    AI_HELP_OPENAI_PROJECT: "proj_EtIFDxHFrgxu0ClK1FIJ8zbn", AI_HELP_OPENAI_ORGANIZATION: "org-PoaPJV9I9P65dZ6W3Lri8w23",
  };
}
