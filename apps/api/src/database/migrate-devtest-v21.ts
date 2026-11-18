import { DevTestMigrationError, runDevTestMigration } from "./migrate-devtest-v19";
import { prepareDevTestPredeploy } from "./migrate-devtest-v20";
import { readFileSync } from "node:fs";

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length === 3 && args[0] === "--prepare-predeploy" && args[1] === "--ca-file") {
    try { console.log(JSON.stringify(prepareDevTestPredeploy(readFileSync(args[2]!), 21))); }
    catch { console.error(JSON.stringify({ result: "BLOCKED", code: "APPROVED_CA_REQUIRED" })); process.exitCode = 1; }
  } else if (args.length === 1 && args[0] === "--help") {
    console.log("node dist/database/migrate-devtest-v21.js --execute-devtest-v21 --writers-excluded --ca-file <approved-public-ca-path>");
  } else {
    void runDevTestMigration(args, process.env, 21).then(() => {
      console.log(JSON.stringify({ result: "PASS", schema: 21, http: false, workers: false }));
    }).catch(error => {
      console.error(JSON.stringify({ result: "BLOCKED", code: error instanceof DevTestMigrationError ? error.code : "MIGRATION_FAILED" }));
      process.exitCode = 1;
    });
  }
}
