import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { runCommercialV21Migration } from "./migrate-devtest-v19";
import { prepareCommercialV21Predeploy } from "./migrate-devtest-v20";
import { validateCommercialTarget } from "./migrate-commercial-v20";

const args = ["--execute-commercial-v21", "--writers-excluded", "--ca-file", "/nonexistent-public-ca.crt"];
const url = "postgresql://postgres.iejwixsxkesqyfrwscdr:synthetic@aws-0-eu-central-1.pooler.supabase.com:5432/postgres";
const fixture = {
  RAILWAY_PROJECT_ID: "e46cb947-e96d-4fbe-8812-cefb98b64425",
  RAILWAY_ENVIRONMENT_ID: "05f0f479-ad4a-4594-a747-465f008784bb",
  RAILWAY_SERVICE_ID: "bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d",
  API_RELEASE_MODE: "maintenance", DATA_STORE: "postgres", DATABASE_TLS_MODE: "verify-full",
  API_SCHEMA_POLICY: "apply", COMMERCIAL_MIGRATION_APPROVED: "v20-to-v21", DATABASE_URL: url,
};

describe("Commercial v21 one-shot boundary", () => {
  it("validates the pinned Commercial session pooler before reading the operator CA", async () => {
    expect(validateCommercialTarget(args, fixture, 21).connectionString).toBe(url);
    await expect(runCommercialV21Migration(args, fixture)).rejects.toThrow("APPROVED_CA_REQUIRED");
    expect(() => prepareCommercialV21Predeploy(Buffer.from("not a certificate"))).toThrow();
  });
  it.each([
    ["RAILWAY_PROJECT_ID", "a8c01a79-56d9-4e44-a50b-b9f5d406b381"],
    ["RAILWAY_ENVIRONMENT_ID", "05f0f479-ad4a-4594-a747-465f008784bc"],
    ["RAILWAY_SERVICE_ID", "a1c2b06e-bf2a-4ed2-bf83-d741bcd991c1"],
    ["DATA_STORE", "memory"], ["API_RELEASE_MODE", "normal"], ["API_SCHEMA_POLICY", "verify"],
    ["COMMERCIAL_MIGRATION_APPROVED", "v18-to-v20"], ["DATABASE_TLS_MODE", "disable"],
    ["PGOPTIONS", ""], ["PGSSLROOTCERT", "/other.crt"], ["PGSSLMODE", "require"], ["NODE_TLS_REJECT_UNAUTHORIZED", "0"],
  ])("rejects an incorrect %s before connecting", (key, value) => {
    expect(() => validateCommercialTarget(args, { ...fixture, [key]: value }, 21)).toThrow();
  });
  it.each([
    url.replace("iejwixsxkesqyfrwscdr", "hvpvodjhmmqklrgshwsw"), url.replace("5432", "6543"),
    url.replace(/\/postgres$/, "/other"), url + "?sslmode=require", url + "#override",
    "postgres://postgres:synthetic@db.iejwixsxkesqyfrwscdr.supabase.co/postgres",
  ])("rejects another database or connection override", databaseUrl => {
    expect(() => validateCommercialTarget(args, { ...fixture, DATABASE_URL: databaseUrl }, 21)).toThrow("DATABASE_BINDING_REJECTED");
  });
  it("refuses ambiguous execution and preserves the historical v20 command boundary", () => {
    for (const input of [[], args.slice(1), [...args, "--force"], ["--execute-client-v21", ...args.slice(1)]])
      expect(() => validateCommercialTarget(input, fixture, 21)).toThrow("EXPLICIT_APPROVAL_REQUIRED");
    expect(() => validateCommercialTarget(args, fixture)).toThrow("EXPLICIT_APPROVAL_REQUIRED");
    const entry = resolve("dist/database/migrate-commercial-v21.js");
    const help = spawnSync(process.execPath, [entry, "--help"], { encoding: "utf8", timeout: 5000 });
    expect(help.status).toBe(0); expect(help.stdout).toContain("--execute-commercial-v21");
    const denied = spawnSync(process.execPath, [entry], { env: {}, encoding: "utf8", timeout: 5000 });
    expect(denied.status).toBe(1); expect(denied.stdout).toBe("");
    expect(JSON.parse(denied.stderr)).toEqual({ result: "BLOCKED", code: "EXPLICIT_APPROVAL_REQUIRED" });
  });
});
