import { ProductionConnectionError } from "./migration-connection";
import { readFileSync } from "node:fs";
import { DevTestMigrationError, runClientV22Migration } from "./migrate-devtest-v19";
import { prepareClientV22Predeploy } from "./migrate-devtest-v20";

/** Explicit one-shot Client Production entrypoint; ordinary startup remains verify-only. */
if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length === 5 && args[0] === "--prepare-predeploy" && args[1] === "--ca-file" && args[3] === "--expected-database-owner") {
    try { console.log(JSON.stringify(prepareClientV22Predeploy(readFileSync(args[2]!), args[4]!))); }
    catch (error) { console.error(JSON.stringify({ result: "BLOCKED", code: error instanceof ProductionConnectionError ? error.code : "APPROVED_CA_REQUIRED" })); process.exitCode = 1; }
  } else if (args.length === 1 && args[0] === "--help") {
    console.log("Local preparation: --prepare-predeploy --ca-file <approved-public-ca-path> --expected-database-owner <reviewed-catalog-role>");
    console.log("node dist/database/migrate-client-v22.js --execute-client-v22 --writers-excluded --ca-file <approved-public-ca-path>");
  } else {
    void runClientV22Migration(args, process.env).then(() => {
      console.log(JSON.stringify({ result: "PASS", schema: 22, http: false, workers: false }));
    }).catch(error => {
      console.error(JSON.stringify({ result: "BLOCKED", code: error instanceof DevTestMigrationError || error instanceof ProductionConnectionError ? error.code : "MIGRATION_FAILED" }));
      process.exitCode = 1;
    });
  }
}
