"use strict";

const { randomBytes } = require("node:crypto");
const { mkdtempSync, readFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");

const { catalogScenarios, previewCatalog } = require("../../apps/api/dist/update-manager/release-catalog-fixtures.js");
const { createLocalStatusServer } = require("../../apps/api/dist/update-manager/local-status-server.js");

async function startCatalogPreview(scenario, options = {}, password = randomBytes(18).toString("base64url")) {
  if (!catalogScenarios.includes(scenario)) throw Error("CATALOG_SCENARIO_INVALID");
  const html = readFileSync(path.join(__dirname, "index.html"), "utf8");
  const blocked = () => { throw Error("SYNTHETIC_CATALOG_ONLY"); };
  const catalog = previewCatalog(scenario, options);
  const server = createLocalStatusServer(password, html, blocked, undefined, undefined, blocked, blocked,
    undefined, undefined, catalog);
  server.once("close", () => catalog.lab?.close());
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
  } catch (error) {
    catalog.lab?.close();
    throw error;
  }
  return { server, password };
}

async function main(args) {
  const scenario = args[0] ?? "first";
  if (args.length > 1 || !catalogScenarios.includes(scenario)) {
    process.stderr.write("Scenarii disponibile: " + catalogScenarios.join(", ") + "\n");
    process.exitCode = 1;
    return;
  }
  const lab = scenario.startsWith("presentation");
  const journalPath = lab ? path.join(mkdtempSync(path.join(tmpdir(), "barrels-catalog-lab-")), "catalog-lab.sqlite") : undefined;
  const { server, password } = await startCatalogPreview(scenario, { journalPath });
  const { port } = server.address();
  process.stdout.write(lab ? "Laborator Web sintetic Development/Test. Execuția reală este dezactivată.\n" :
    "Catalog sintetic Development/Test. Instalarea este dezactivată.\n");
  process.stdout.write("Deschide http://127.0.0.1:" + port + "/\nUtilizator local: operator\nParolă locală temporară: " + password + "\n");
  if (journalPath) process.stdout.write("Jurnal SQLite de laborator: " + journalPath + "\n");
  const stop = () => server.close();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

if (require.main === module) main(process.argv.slice(2)).catch(() => {
  process.stderr.write("Catalogul sintetic nu a putut porni.\n");
  process.exitCode = 1;
});
module.exports = { startCatalogPreview };
