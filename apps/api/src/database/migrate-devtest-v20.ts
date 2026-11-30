import {
  DevTestMigrationError, migrateLegacyDevTestSchema, runDevTestMigration, validateDevTestMigration,
} from "./migrate-devtest-v19";
import type { SchemaExecutor } from "./schema-contract";
import { createHash, X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";

import { caSha256, expectedDatabaseOwner } from "./migration-connection";

/** Same reviewed v19 Node wrapper: no shell chaining, exactly one child, strict receipt. Public CA only. */
function preparePinnedPredeploy(bytes: Buffer, target: 20 | 21 | 22 | 23, scope: "devtest" | "client" | "commercial", owner?: string) {
  const certificate = new X509Certificate(bytes);
  if (createHash("sha256").update(bytes).digest("hex") !== caSha256 || !certificate.ca ||
      Date.parse(certificate.validFrom) > Date.now() || Date.parse(certificate.validTo) < Date.now())
    throw new DevTestMigrationError("APPROVED_CA_REQUIRED");
  const childApproval = scope === "commercial" ? `,COMMERCIAL_MIGRATION_APPROVED:"v${target - 1}-to-v${target}"` : "";
  const childOwner = target === 22 && scope !== "devtest"
    ? `,V22_EXPECTED_DATABASE_OWNER:${JSON.stringify(expectedDatabaseOwner({ V22_EXPECTED_DATABASE_OWNER: owner }))}` : "";
  const script = [
    'const f=require("node:fs"),c=require("node:crypto"),cp=require("node:child_process");',
    'const fail=code=>{console.error(JSON.stringify({result:"BLOCKED",code}));process.exitCode=1;};',
    'try{if(process.argv.length!==1)throw Error("UNEXPECTED_PREDEPLOY_ARGUMENTS");',
    `const b=Buffer.from("${bytes.toString("base64")}","base64"),p="/tmp/barrels-${scope}-ca.crt",expected="${caSha256}";`,
    'if(c.createHash("sha256").update(b).digest("hex")!==expected)throw Error("APPROVED_CA_REQUIRED");',
    'const cert=new c.X509Certificate(b);if(!cert.ca||Date.parse(cert.validFrom)>Date.now()||Date.parse(cert.validTo)<Date.now())throw Error("APPROVED_CA_REQUIRED");',
    'f.writeFileSync(p,b,{flag:"wx",mode:384});',
    'if(c.createHash("sha256").update(f.readFileSync(p)).digest("hex")!==expected)throw Error("APPROVED_CA_REQUIRED");',
    'console.log("APPROVED_PUBLIC_CA_VERIFIED");console.log("MIGRATION_CLI_START");',
    `const r=cp.spawnSync(process.execPath,["/app/apps/api/dist/database/migrate-${scope}-v${target}.js","--execute-${scope}-v${target}","--writers-excluded","--ca-file",p],{env:{...process.env,API_RELEASE_MODE:"maintenance",API_SCHEMA_POLICY:"apply"${childApproval}${childOwner}},encoding:"utf8",stdio:["ignore","pipe","pipe"],maxBuffer:65536});`,
    'if(r.error||r.signal||!Number.isInteger(r.status)){fail("MIGRATION_CHILD_INTERRUPTED");}',
    'else if(r.status!==0){let e;try{e=JSON.parse(r.stderr.trim());}catch{}fail(e&&/^[A-Z_]{1,80}$/.test(e.code)?e.code:"MIGRATION_CHILD_FAILED");process.exitCode=r.status>0&&r.status<256?r.status:1;}',
    `else{let receipt;try{receipt=JSON.parse(r.stdout.trim());}catch{}if(!receipt||receipt.result!=="PASS"||receipt.schema!==${target}||receipt.http!==false||receipt.workers!==false)throw Error("MIGRATION_SUCCESS_RECEIPT_MISSING");console.log(JSON.stringify({result:"PASS",schema:${target},http:false,workers:false}));}`,
    '}catch(e){fail(["UNEXPECTED_PREDEPLOY_ARGUMENTS","APPROVED_CA_REQUIRED","MIGRATION_SUCCESS_RECEIPT_MISSING"].includes(e.message)?e.message:"PREDEPLOY_WRAPPER_FAILED");}',
  ].join("");
  if (script.includes("'")) throw new DevTestMigrationError("UNSAFE_COMMAND_QUOTING");
  return { preDeployCommand: ["node -e '" + script + "'"], preDeployTimeoutSeconds: 300 };
}

export const prepareDevTestPredeploy = (bytes: Buffer, target: 20 | 21 | 22 | 23) => preparePinnedPredeploy(bytes, target, "devtest");
export const prepareClientV21Predeploy = (bytes: Buffer) => preparePinnedPredeploy(bytes, 21, "client");
export const prepareCommercialV21Predeploy = (bytes: Buffer) => preparePinnedPredeploy(bytes, 21, "commercial");
export const prepareCommercialV22Predeploy = (bytes: Buffer, owner: string) => preparePinnedPredeploy(bytes, 22, "commercial", owner);
export const prepareDevTestV20Predeploy = (bytes: Buffer) => prepareDevTestPredeploy(bytes, 20);

/** Separate explicit authorization flag; no bootstrap, HTTP, initializer or workers. */
export const validateDevTestV20Migration = (args: string[], env: NodeJS.ProcessEnv) =>
  validateDevTestMigration(args, env, 20);
export const migrateLegacyV19ToV20 = (db: SchemaExecutor, expectedDatabase = "postgres", signal?: AbortSignal) =>
  migrateLegacyDevTestSchema(db, 20, expectedDatabase, signal);
export const runDevTestV20Migration = (args: string[], env: NodeJS.ProcessEnv) =>
  runDevTestMigration(args, env, 20);

if (require.main === module) {
  if (process.argv.length === 5 && process.argv[2] === "--prepare-predeploy" && process.argv[3] === "--ca-file") {
    try { console.log(JSON.stringify(prepareDevTestV20Predeploy(readFileSync(process.argv[4]!)))); }
    catch { console.error(JSON.stringify({ result: "BLOCKED", code: "APPROVED_CA_REQUIRED" })); process.exitCode = 1; }
  } else if (process.argv.length === 3 && process.argv[2] === "--help") {
    console.log("node dist/database/migrate-devtest-v20.js --execute-devtest-v20 --writers-excluded --ca-file <approved-public-ca-path>");
  } else {
    void runDevTestV20Migration(process.argv.slice(2), process.env).then(() => {
      console.log(JSON.stringify({ result: "PASS", schema: 20, http: false, workers: false }));
    }).catch(error => {
      console.error(JSON.stringify({ result: "BLOCKED", code: error instanceof DevTestMigrationError ? error.code : "MIGRATION_FAILED" }));
      process.exitCode = 1;
    });
  }
}
