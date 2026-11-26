import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { runClientV22Migration, validateClientV22Migration } from "./migrate-devtest-v19";
import { prepareClientV22Predeploy } from "./migrate-devtest-v20";
import { preflightDatabaseUrl } from "./preflight-v22";
import { assertApprovedProductionCa } from "./migration-connection";

const args = ["--execute-client-v22", "--writers-excluded", "--ca-file", "/absent-test-ca"];
// These identifiers are public deployment metadata. No test opens a provider connection.
const environment = {
  V22_EXPECTED_DATABASE_OWNER: "postgres",
  RAILWAY_PROJECT_ID: "a8c01a79-56d9-4e44-a50b-b9f5d406b381",
  RAILWAY_ENVIRONMENT_ID: "864f7470-3b98-467a-9f60-e0042c87df99",
  RAILWAY_SERVICE_ID: "c0e77764-8416-4994-8c87-d42384cc60f8",
  API_RELEASE_MODE: "maintenance", API_SCHEMA_POLICY: "apply", DATA_STORE: "postgres",
  DATABASE_URL: "postgresql://postgres.hvpvodjhmmqklrgshwsw:synthetic@aws-0-eu-central-1.pooler.supabase.com:5432/postgres",
};

describe("Client v22 single-use boundary", () => {
  it("pins the read-only preflight to the accepted session pooler, LEGACY profile and approved public CA", () => {
    expect(preflightDatabaseUrl("client", environment).hostname).toBe("aws-0-eu-central-1.pooler.supabase.com");
    const differentPool = environment.DATABASE_URL.replace("aws-0-eu-central-1", "aws-1-eu-west-1");
    expect(() => preflightDatabaseUrl("client", {...environment,DATABASE_URL:differentPool})).toThrow("V22_TARGET_MISMATCH");
    expect(() => preflightDatabaseUrl("client", {...environment,DATABASE_PROVIDER_PROFILE:"supabase-clean-v1"})).toThrow("V22_LEGACY_PROFILE_REQUIRED");
    expect(() => assertApprovedProductionCa(Buffer.from("synthetic-untrusted-ca"))).toThrow("V22_APPROVED_CA_REQUIRED");
  });
  it("accepts only the pinned logical instance and verified TLS route", async () => {
    expect(validateClientV22Migration(args, environment).caFile).toBe(args[3]);
    await expect(runClientV22Migration(args, environment)).rejects.toThrow("APPROVED_CA_REQUIRED");
    expect(() => prepareClientV22Predeploy(Buffer.from("synthetic-invalid"), "postgres")).toThrow();
  });
  it.each([
    ["V22_EXPECTED_DATABASE_OWNER", ""], ["V22_EXPECTED_DATABASE_OWNER", "invalid/name"],
    ["RAILWAY_PROJECT_ID", "other"], ["RAILWAY_ENVIRONMENT_ID", "other"], ["RAILWAY_SERVICE_ID", "other"],
    ["DATABASE_PROVIDER_PROFILE", "supabase-clean-v1"], ["PGOPTIONS", "-c application_name=test"],
    ["API_RELEASE_MODE", "normal"], ["API_SCHEMA_POLICY", "verify"], ["DATA_STORE", "memory"],
    ["DATABASE_URL", environment.DATABASE_URL.replace("hvpvodjhmmqklrgshwsw", "different")],
    ["DATABASE_URL", environment.DATABASE_URL.replace("5432", "6543")],
    ["DATABASE_URL", environment.DATABASE_URL + "?sslmode=disable"],
  ])("refuses a mismatched %s before connecting", (key, value) => {
    expect(() => validateClientV22Migration(args, {...environment, [key]:value})).toThrow();
  });
  it("rejects replay of the older CLI or the Dev/Test CLI", () => {
    for (const command of ["--execute-client-v21", "--execute-devtest-v22"]) {
      expect(() => validateClientV22Migration([command, ...args.slice(1)], environment)).toThrow();
    }
  });
  it("runs the compiled entrypoint without HTTP, workers or a connection on rejection", () => {
    const entry = resolve("dist/database/migrate-client-v22.js");
    const env = { PATH:process.env.PATH, SystemRoot:process.env.SystemRoot };
    const help = spawnSync(process.execPath, [entry, "--help"], {env, encoding:"utf8"});
    expect(help.status).toBe(0);
    expect(help.stdout).toContain(args[0]);
    const denial = spawnSync(process.execPath, [entry, ...args], {env, encoding:"utf8"});
    expect(denial.status).toBe(1);
    expect(JSON.parse(denial.stderr)).toMatchObject({result:"BLOCKED"});
    expect(denial.stdout).toBe("");
  });
});
