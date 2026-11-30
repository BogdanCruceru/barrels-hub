import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { runCommercialV22Migration, validateCommercialV22Migration } from "./migrate-devtest-v19";
import { prepareCommercialV22Predeploy } from "./migrate-devtest-v20";
import { preflightDatabaseUrl } from "./preflight-v22";
import { assertApprovedProductionCa } from "./migration-connection";
import { validateCommercialTarget } from "./migrate-commercial-v20";

const args = ["--execute-commercial-v22", "--writers-excluded", "--ca-file", "/absent-test-ca"];
// These identifiers are public deployment metadata. No test opens a provider connection.
const environment = {
  V22_EXPECTED_DATABASE_OWNER: "postgres",
  RAILWAY_PROJECT_ID: "e46cb947-e96d-4fbe-8812-cefb98b64425",
  RAILWAY_ENVIRONMENT_ID: "05f0f479-ad4a-4594-a747-465f008784bb",
  RAILWAY_SERVICE_ID: "bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d",
  API_RELEASE_MODE: "maintenance", API_SCHEMA_POLICY: "apply", DATA_STORE: "postgres",
  DATABASE_TLS_MODE: "verify-full", COMMERCIAL_MIGRATION_APPROVED: "v21-to-v22",
  DATABASE_URL: "postgresql://postgres.iejwixsxkesqyfrwscdr:synthetic@aws-0-eu-central-1.pooler.supabase.com:5432/postgres",
};

describe("Commercial v22 single-use boundary", () => {
  it("pins the read-only preflight to the accepted session pooler, LEGACY profile and approved public CA", () => {
    expect(preflightDatabaseUrl("commercial", environment).hostname).toBe("aws-0-eu-central-1.pooler.supabase.com");
    const differentPool = environment.DATABASE_URL.replace("aws-0-eu-central-1", "aws-1-eu-west-1");
    expect(() => preflightDatabaseUrl("commercial", {...environment,DATABASE_URL:differentPool})).toThrow("V22_TARGET_MISMATCH");
    expect(() => preflightDatabaseUrl("commercial", {...environment,DATABASE_PROVIDER_PROFILE:"supabase-clean-v1"})).toThrow("V22_LEGACY_PROFILE_REQUIRED");
    expect(() => assertApprovedProductionCa(Buffer.from("synthetic-untrusted-ca"))).toThrow("V22_APPROVED_CA_REQUIRED");
  });
  it("accepts only the pinned logical instance and verified TLS route", async () => {
    expect(validateCommercialV22Migration(args, environment).caFile).toBe(args[3]);
    await expect(runCommercialV22Migration(args, environment)).rejects.toThrow("APPROVED_CA_REQUIRED");
    expect(() => prepareCommercialV22Predeploy(Buffer.from("synthetic-invalid"), "postgres")).toThrow();
  });
  it.each([
    ["V22_EXPECTED_DATABASE_OWNER", ""], ["V22_EXPECTED_DATABASE_OWNER", "invalid/name"],
    ["RAILWAY_PROJECT_ID", "other"], ["RAILWAY_ENVIRONMENT_ID", "other"], ["RAILWAY_SERVICE_ID", "other"],
    ["DATABASE_PROVIDER_PROFILE", "supabase-clean-v1"], ["PGOPTIONS", "-c application_name=test"],
    ["API_RELEASE_MODE", "normal"], ["API_SCHEMA_POLICY", "verify"], ["DATA_STORE", "memory"],
    ["DATABASE_URL", environment.DATABASE_URL.replace("iejwixsxkesqyfrwscdr", "different")],
    ["DATABASE_URL", environment.DATABASE_URL.replace("5432", "6543")],
    ["DATABASE_URL", environment.DATABASE_URL + "?sslmode=disable"],
    ["DATABASE_TLS_MODE", "require"], ["COMMERCIAL_MIGRATION_APPROVED", "v20-to-v21"],
  ])("refuses a mismatched %s before connecting", (key, value) => {
    expect(() => validateCommercialV22Migration(args, {...environment, [key]:value})).toThrow();
  });
  it("rejects replay of the older CLI or the Dev/Test CLI", () => {
    for (const command of ["--execute-commercial-v21", "--execute-devtest-v22"]) {
      expect(() => validateCommercialV22Migration([command, ...args.slice(1)], environment)).toThrow();
    }
  });
  it("binds the v23 guarded operator to the exact Commercial target and v22-to-v23 approval", () => {
    const command = ["--execute-commercial-v23", ...args.slice(1)];
    const approved = { ...environment, COMMERCIAL_MIGRATION_APPROVED: "v22-to-v23" };
    expect(validateCommercialTarget(command, approved, 23).caFile).toBe(args[3]);
    expect(() => validateCommercialTarget(command, environment, 23)).toThrow("EXPLICIT_APPROVAL_REQUIRED");
    expect(() => validateCommercialTarget(command, { ...approved, RAILWAY_SERVICE_ID: "other" }, 23))
      .toThrow("COMMERCIAL_TARGET_REQUIRED");
  });
  it("runs the compiled entrypoint without HTTP, workers or a connection on rejection", () => {
    const entry = resolve("dist/database/migrate-commercial-v22.js");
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
