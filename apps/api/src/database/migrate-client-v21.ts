import { readFileSync } from "node:fs";
import { DevTestMigrationError, runClientV21Migration } from "./migrate-devtest-v19";
import { prepareClientV21Predeploy } from "./migrate-devtest-v20";

/** Explicit one-shot Client Production entrypoint; ordinary startup remains verify-only. */
if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length === 3 && args[0] === "--prepare-predeploy" && args[1] === "--ca-file") {
    try { console.log(JSON.stringify(prepareClientV21Predeploy(readFileSync(args[2]!)))); }
    catch { console.error(JSON.stringify({ result: "BLOCKED", code: "APPROVED_CA_REQUIRED" })); process.exitCode = 1; }
  } else if (args.length === 1 && args[0] === "--help") {
    console.log("node dist/database/migrate-client-v21.js --execute-client-v21 --writers-excluded --ca-file <approved-public-ca-path>");
  } else {
    void runClientV21Migration(args, process.env).then(() => {
      console.log(JSON.stringify({ result: "PASS", schema: 21, http: false, workers: false }));
    }).catch(error => {
      console.error(JSON.stringify({ result: "BLOCKED", code: error instanceof DevTestMigrationError ? error.code : "MIGRATION_FAILED" }));
      process.exitCode = 1;
    });
  }
}
