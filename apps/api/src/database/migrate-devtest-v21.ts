import { DevTestMigrationError, runDevTestMigration } from "./migrate-devtest-v19";
import { prepareDevTestPredeploy } from "./migrate-devtest-v20";
import { readFileSync } from "node:fs";

export function runVersionedDevTestCli(target: 21 | 22 | 23) {
  const args = process.argv.slice(2);
  if (args.length === 3 && args[0] === "--prepare-predeploy" && args[1] === "--ca-file") {
    try { console.log(JSON.stringify(prepareDevTestPredeploy(readFileSync(args[2]!), target))); }
    catch { console.error(JSON.stringify({ result: "BLOCKED", code: "APPROVED_CA_REQUIRED" })); process.exitCode = 1; }
  } else if (args.length === 1 && args[0] === "--help") {
    console.log(`node dist/database/migrate-devtest-v${target}.js --execute-devtest-v${target} --writers-excluded --ca-file <approved-public-ca-path>`);
  } else {
    void runDevTestMigration(args, process.env, target).then(() => {
      console.log(JSON.stringify({ result: "PASS", schema: target, http: false, workers: false }));
    }).catch(error => {
      console.error(JSON.stringify({ result: "BLOCKED", code: error instanceof DevTestMigrationError ? error.code : "MIGRATION_FAILED" }));
      process.exitCode = 1;
    });
  }
}

if (require.main === module) runVersionedDevTestCli(21);
