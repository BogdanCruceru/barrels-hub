import { CommercialMigrationError } from "./migrate-commercial-v20";
import { readFileSync } from "node:fs";
import { DevTestMigrationError, runCommercialV21Migration } from "./migrate-devtest-v19";
import { prepareCommercialV21Predeploy } from "./migrate-devtest-v20";

/** Explicit one-shot Commercial entrypoint; ordinary startup remains verify-only. */
if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length === 3 && args[0] === "--prepare-predeploy" && args[1] === "--ca-file") {
    try { console.log(JSON.stringify(prepareCommercialV21Predeploy(readFileSync(args[2]!)))); }
    catch { console.error(JSON.stringify({ result: "BLOCKED", code: "APPROVED_CA_REQUIRED" })); process.exitCode = 1; }
  } else if (args.length === 1 && args[0] === "--help") {
    console.log("node dist/database/migrate-commercial-v21.js --execute-commercial-v21 --writers-excluded --ca-file <approved-public-ca-path>");
  } else {
    void runCommercialV21Migration(args, process.env).then(() => {
      console.log(JSON.stringify({ result: "PASS", schema: 21, http: false, workers: false }));
    }).catch(error => {
      console.error(JSON.stringify({ result: "BLOCKED", code: error instanceof DevTestMigrationError || error instanceof CommercialMigrationError ? error.code : "MIGRATION_FAILED" }));
      process.exitCode = 1;
    });
  }
}
