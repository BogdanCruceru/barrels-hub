"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");

function resolvePackage(name, from) {
  const local = createRequire(path.join(from, "package.json"));
  try { return fs.realpathSync(path.dirname(local.resolve(name + "/package.json"))); }
  catch {
    let dir = path.dirname(local.resolve(name));
    for (; path.dirname(dir) !== dir; dir = path.dirname(dir)) {
      const file = path.join(dir, "package.json");
      if (fs.existsSync(file) && JSON.parse(fs.readFileSync(file, "utf8")).name === name) return fs.realpathSync(dir);
    }
    throw Error("DESKTOP_DEPENDENCY_UNRESOLVED: " + name);
  }
}

function copyRuntime(source, target, graphical) {
  const top = { directory: target, installed: new Map(), parent: null };
  const expand = [];
  function install(name, from, level) {
    assert.match(name, /^(?:@[a-z0-9_.-]+\/)?[a-z0-9_.-]+$/i);
    const dir = resolvePackage(name, from);
    for (let ancestor = level; ancestor; ancestor = ancestor.parent) {
      const current = ancestor.installed.get(name);
      if (current === dir) return;
      if (current) break;
    }
    const dest = path.resolve(level.directory, name);
    assert.ok(dest.startsWith(level.directory + path.sep) && !fs.existsSync(dest));
    fs.cpSync(dir, dest, { recursive: true, errorOnExist: true, force: false,
      filter: file => !path.relative(dir, file).split(path.sep).some(part => part === "node_modules" || part === ".git") });
    level.installed.set(name, dir);
    expand.push({ dir, child: { directory: path.join(dest, "node_modules"), installed: new Map(), parent: level } });
  }

  // The shared dashboard eagerly loads its Commercial controller even in preview.
  const packages = ["pg", "@nestjs/config", "@nestjs/common", "reflect-metadata", "rxjs"];
  if (graphical) packages.push("playwright-core");
  for (const name of packages) install(name, source, top);
  for (const { dir, child } of expand) {
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    for (const dep of Object.keys(manifest.dependencies ?? {})) install(dep, dir, child);
    for (const peer of Object.keys(manifest.peerDependencies ?? {})) {
      if (!manifest.peerDependenciesMeta?.[peer]?.optional) install(peer, dir, child);
    }
  }
  console.log("Pinned Desktop runtime packages: " + expand.length);
}

const [, , source, target, mode] = process.argv;
if (!source || !target || process.argv.length > 5 || mode !== undefined && mode !== "--graphical")
  throw Error("DESKTOP_RUNTIME_ARGUMENTS_INVALID");
copyRuntime(path.resolve(source), path.resolve(target), mode === "--graphical");
