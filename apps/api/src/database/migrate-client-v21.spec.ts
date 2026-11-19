import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { validateClientV21Migration, runClientV21Migration } from "./migrate-devtest-v19";

const args = ["--execute-client-v21", "--writers-excluded", "--ca-file", "/public-ca.crt"];
const environment = (): NodeJS.ProcessEnv => ({
  RAILWAY_PROJECT_ID: "a8c01a79-56d9-4e44-a50b-b9f5d406b381",
  RAILWAY_ENVIRONMENT_ID: "864f7470-3b98-467a-9f60-e0042c87df99",
  RAILWAY_SERVICE_ID: "c0e77764-8416-4994-8c87-d42384cc60f8",
  API_RELEASE_MODE: "maintenance",
  API_SCHEMA_POLICY: "apply",
  DATA_STORE: "postgres",
  DATABASE_URL: "postgresql://postgres.hvpvodjhmmqklrgshwsw:synthetic-only@aws-0-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=require",
});

// Pure target-binding tests. Even accepted bindings here are never used for connection.
describe("Client Production v21 migration boundary", () => {
  it("accepts the exact session pooler but replaces implicit SSL settings with pinned TLS", () => {
    const binding = validateClientV21Migration(args, environment());
    expect(new URL(binding.connectionString).search).toBe("");
    expect(binding.caFile).toBe("/public-ca.crt");
  });
  it("also accepts only the exact direct Postgres endpoint", () => {
    expect(validateClientV21Migration(args, { ...environment(), DATABASE_URL:
      "postgres://postgres:synthetic-only@db.hvpvodjhmmqklrgshwsw.supabase.co/postgres" })).toBeDefined();
  });
  it.each([
    ["RAILWAY_PROJECT_ID", "a7e9f609-19e0-43c6-bb00-0f2b0f3e6941"],
    ["RAILWAY_ENVIRONMENT_ID", "d1e67287-4880-47c7-aae5-f98f48141298"],
    ["RAILWAY_SERVICE_ID", "e0d6b60a-98f9-443a-a48d-e12c2acf970e"],
    ["API_RELEASE_MODE", "normal"],
    ["DATA_STORE", "memory"],
  ])("fails closed on a wrong %s", (key, value) => {
    expect(() => validateClientV21Migration(args, { ...environment(), [key]: value })).toThrow("CLIENT_PRODUCTION_TARGET_REQUIRED");
  });
  it.each([
    "postgres://postgres:synthetic-only@db.ogjorcenpvkrknjvarve.supabase.co/postgres",
    "postgres://postgres.other:synthetic-only@aws-0-eu-central-1.pooler.supabase.com/postgres",
    "postgres://postgres.hvpvodjhmmqklrgshwsw:synthetic-only@aws-0-eu-central-1.pooler.supabase.com:6543/postgres",
    "postgres://postgres:synthetic-only@db.hvpvodjhmmqklrgshwsw.supabase.co/other",
    "postgres://postgres:synthetic-only@127.0.0.1/postgres",
    "not-a-url",
  ])("rejects other database identities without connecting", (url) => {
    expect(() => validateClientV21Migration(args, { ...environment(), DATABASE_URL: url })).toThrow("DATABASE_BINDING_REJECTED");
  });
  it.each(["?host=other", "?sslmode=disable", "?sslmode=no-verify", "?sslkey=/private/key"])("rejects TLS/connection overrides", (suffix) => {
    const env = environment(); env.DATABASE_URL = env.DATABASE_URL!.split("?")[0] + suffix;
    expect(() => validateClientV21Migration(args, env)).toThrow("DATABASE_PARAMETERS_REJECTED");
  });
  it("never treats normal startup or an argument for another target as authorization", async () => {
    for (const policy of ["verify", undefined, "invalid"]) {
      expect(() => validateClientV21Migration(args, { ...environment(), API_SCHEMA_POLICY: policy })).toThrow("EXPLICIT_MIGRATION_POLICY_REQUIRED");
    }
    for (const a of [[], args.slice(1), [...args, "--force"], ["--execute-devtest-v21", ...args.slice(1)]])
      expect(() => validateClientV21Migration(a, environment())).toThrow("EXPLICIT_AUTHORIZATION_REQUIRED");
    await expect(runClientV21Migration([], {})).rejects.toThrow("EXPLICIT_AUTHORIZATION_REQUIRED");
  });
  it("compiled CLI help and denial are process-safe and reveal only categorical errors", () => {
    const entry = resolve("dist/database/migrate-client-v21.js");
    const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot };
    const help = spawnSync(process.execPath, [entry, "--help"], { encoding: "utf8", env, timeout: 5000 });
    expect(help.status).toBe(0); expect(help.stderr).toBe(""); expect(help.stdout).toContain("--execute-client-v21");
    const denied = spawnSync(process.execPath, [entry, ...args], { encoding: "utf8", env, timeout: 5000 });
    expect(denied.status).toBe(1); expect(denied.stdout).toBe("");
    expect(JSON.parse(denied.stderr)).toEqual({ result: "BLOCKED", code: "CLIENT_PRODUCTION_TARGET_REQUIRED" });
  });
});
