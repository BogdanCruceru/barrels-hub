"use strict";

const { randomBytes } = require("node:crypto");
const { readFileSync } = require("node:fs");
const path = require("node:path");

const { catalogScenarios, previewCatalog } = require("../../apps/api/dist/update-manager/release-catalog-fixtures.js");
const { createLocalStatusServer } = require("../../apps/api/dist/update-manager/local-status-server.js");
const args = process.argv.slice(2);
const scenario = args[0] ?? "first";
if (args.length > 1 || !catalogScenarios.includes(scenario)) {
  process.stderr.write("Scenarii disponibile: " + catalogScenarios.join(", ") + "\n");
  process.exitCode = 1;
} else {
  const password = randomBytes(18).toString("base64url");
  const html = readFileSync(path.join(__dirname, "index.html"), "utf8");
  const blocked = () => { throw Error("SYNTHETIC_CATALOG_ONLY"); };
  const catalog = previewCatalog(scenario);
  const server = createLocalStatusServer(password, html, blocked, undefined, undefined, blocked, blocked,
    undefined, undefined, catalog);
  server.on("error", () => { process.stderr.write("Catalogul sintetic nu a putut porni.\n"); process.exitCode = 1; });
  server.listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    process.stdout.write(catalog.lab ? "Laborator Web sintetic Development/Test. Execuția reală este dezactivată.\n" :
      "Catalog sintetic Development/Test. Instalarea este dezactivată.\n");
    process.stdout.write("Deschide http://127.0.0.1:" + port + "/\nUtilizator local: operator\nParolă locală temporară: " + password + "\n");
  });
}
