import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { assertApprovedProductionCa } from "./hosted-help-ca";
import { clientDisclosurePolicy, commercialDisclosurePolicy, hostedHelpConfig } from "./hosted-help-config";

const cert = Buffer.from("public CA boundary fixture");
vi.mock("node:fs", async importOriginal => ({
  ...await importOriginal<typeof import("node:fs")>(),
  readFileSync: vi.fn((name: string) => {
    if (name !== "/tmp/barrels-client-ca.A1b2C3") throw new Error("Unbound test CA");
    return Buffer.from("public CA boundary fixture");
  }),
}));
vi.mock("./hosted-help-ca", () => ({
  assertApprovedProductionCa: vi.fn((ca: Buffer) => {
    if (ca.toString() !== "public CA boundary fixture") throw new Error("Untrusted test CA");
  }),
}));

const binding = (name: "COMMERCIAL" | "CLIENT_PRODUCTION", databaseProject: string, railwayProject: string,
  railwayEnvironment: string, railwayService: string, openAiProject: string) => ({
  NODE_ENV: "production", DATA_STORE: "postgres", API_SCHEMA_POLICY: "verify",
  ["AI_HELP_HOSTED_" + name]: "true",
  AI_HELP_HOSTED_DATABASE: "postgres", AI_HELP_HOSTED_INSTANCE: (name === "COMMERCIAL" ? "commercial-" : "client-") + databaseProject,
  RAILWAY_PROJECT_ID: railwayProject, RAILWAY_ENVIRONMENT_ID: railwayEnvironment, AI_HELP_HOSTED_ENVIRONMENT_ID: railwayEnvironment,
  RAILWAY_SERVICE_ID: railwayService, AI_HELP_OPENAI_PROJECT: openAiProject,
  AI_HELP_OPENAI_ORGANIZATION: "org-PoaPJV9I9P65dZ6W3Lri8w23",
  AI_HELP_OPENAI_API_KEY: ["sk", "proj", randomBytes(24).toString("base64url")].join("-"),
  DATABASE_URL: "postgresql://postgres." + databaseProject + ":synthetic-db@aws-0-eu-central-1.pooler.supabase.com/postgres",
  AI_HELP_LEDGER_DATABASE_URL: "postgresql://ai_help_runtime." + databaseProject + ":synthetic-ledger@aws-0-eu-central-1.pooler.supabase.com/postgres?sslmode=verify-full",
});

function clientProfile(): NodeJS.ProcessEnv {
  const values = binding("CLIENT_PRODUCTION", "hvpvodjhmmqklrgshwsw", "a8c01a79-56d9-4e44-a50b-b9f5d406b381",
    "864f7470-3b98-467a-9f60-e0042c87df99", "c0e77764-8416-4994-8c87-d42384cc60f8", "proj_Z8M0w2gOJTySmnsl2IsA485X");
  return { ...values, AI_HELP_CLIENT_DISCLOSURE_POLICY: clientDisclosurePolicy,
    DATABASE_URL: values.DATABASE_URL + "?sslmode=verify-full&sslrootcert=%2Ftmp%2Fbarrels-client-ca.A1b2C3" };
}

function commercialProfile(): NodeJS.ProcessEnv {
  return { ...binding("COMMERCIAL", "iejwixsxkesqyfrwscdr", "e46cb947-e96d-4fbe-8812-cefb98b64425",
    "05f0f479-ad4a-4594-a747-465f008784bb", "bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d", "proj_EtIFDxHFrgxu0ClK1FIJ8zbn"),
    AI_HELP_COMMERCIAL_DISCLOSURE_POLICY: commercialDisclosurePolicy, COMMERCIAL_STARTUP_MODE: "verify-legacy-v24",
    DATABASE_TLS_MODE: "verify-full", DATABASE_TLS_CA_PEM: cert.toString() };
}

describe("released AI instance bindings", () => {
  it("reuses each production binding and passes only the validated CA to its ledger pool", async () => {
    const commercial = hostedHelpConfig(commercialProfile(), "linux");
    const client = hostedHelpConfig(clientProfile(), "linux");
    expect(commercial).toMatchObject({ commercial: true, ledgerTlsCa: cert });
    expect(client).toMatchObject({ clientProduction: true, ledgerTlsCa: cert });
    for (const config of [commercial!, client!]) {
      expect(new URL(config.ledgerUrl).search).toBe("");
      expect(config).not.toHaveProperty("semantic");
    }
    expect(assertApprovedProductionCa).toHaveBeenCalledWith(cert);
    const actual = await vi.importActual<typeof import("./hosted-help-ca")>("./hosted-help-ca");
    expect(() => actual.assertApprovedProductionCa(cert)).toThrow("AI_HELP_APPROVED_CA_REQUIRED");
  });

  it("rejects mixed instance flags, crossed project/ledger bindings, and weakened verify-full", () => {
    const client = clientProfile(), commercial = commercialProfile();
    for (const env of [
      { ...client, AI_HELP_HOSTED_DEVTEST: "true" },
      { ...commercial, AI_HELP_HOSTED_CLIENT_PRODUCTION: "true" },
      { ...commercial, AI_HELP_HOSTED_COMMERCIAL: "false", AI_HELP_HOSTED_DEVTEST: "true" },
      { ...client, AI_HELP_HOSTED_CLIENT_PRODUCTION: "false", AI_HELP_HOSTED_DEVTEST: "true" },
      { ...client, RAILWAY_SERVICE_ID: commercial.RAILWAY_SERVICE_ID },
      { ...commercial, AI_HELP_LEDGER_DATABASE_URL: client.AI_HELP_LEDGER_DATABASE_URL },
      { ...client, AI_HELP_OPENAI_PROJECT: commercial.AI_HELP_OPENAI_PROJECT },
      { ...client, NODE_TLS_REJECT_UNAUTHORIZED: "0" },
      { ...commercial, DATABASE_TLS_CA_PEM: "unexpected CA" },
      { ...commercial, DATABASE_TLS_MODE: "require" },
    ]) expect(hostedHelpConfig(env, "linux")).toBeNull();
  });
});
