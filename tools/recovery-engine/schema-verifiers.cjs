"use strict";

const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { createRequire } = require("node:module");
const fs = require("node:fs");
const { check, sha256, publish, regular, safeDirectory } = require("./local-files.cjs");

const schemaSource = "6ae21fb154db5c7036dc28fcc461cc0152683ed1";
const modules = ["schema-contract", "schema-v21", "schema-v22", "schema-v23", "v22-permissions"];
const repository = path.resolve(__dirname, "../..");
const app = createRequire(path.join(repository, "apps/api/package.json"));
function schemaVerifiers(root) {
  const ts = app("typescript");
  const dir = safeDirectory(path.join(root, "schema-validators"), true);
  const exe = process.platform === "win32" ? path.join(process.env.ProgramFiles || "C:\\Program Files", "Git/cmd/git.exe") : "git";
  for (const name of modules) {
    const result = spawnSync(exe, ["--no-lazy-fetch", "--no-replace-objects", "--no-optional-locks", "show",
      schemaSource + ":apps/api/src/database/" + name + ".ts"], {
      cwd: repository, shell: false, windowsHide: true, timeout: 5000, maxBuffer: 1024 * 1024,
      env: {
        PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR,
        GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1",
      },
    });
    check(result.status === 0 && !result.error, "LAB_PINNED_SCHEMA_SOURCE_MISSING");
    const generated = ts.transpileModule(result.stdout.toString("utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const target = path.join(dir, name + ".js");
    if (!fs.existsSync(target)) publish(target, generated);
    check(sha256(regular(target, 1024 * 1024)) === sha256(generated), "LAB_SCHEMA_HELPER_DRIFT");
  }
  const names = fs.readdirSync(dir).sort();
  check(JSON.stringify(names) === JSON.stringify(modules.map(name => name + ".js").sort()), "LAB_SCHEMA_HELPER_FILES");
  return {
    22: require(path.join(dir, "schema-v22.js")).verifySchemaMigrationV22,
    23: require(path.join(dir, "schema-v23.js")).verifySchemaMigrationV23,
  };
}
module.exports = { schemaVerifiers, schemaSource };
