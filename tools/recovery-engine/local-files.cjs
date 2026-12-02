"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

function check(value, code) {
  if (!value) throw new Error(code);
}
const sha256 = value => createHash("sha256").update(value).digest("hex");
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}
const digest = value => sha256(canonical(value));
const samePath = (a, b) => process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;

function readyId(value) {
  check(typeof value === "string" && /^[a-z][a-z0-9_]{2,29}$/.test(value) &&
    !/^(?:con|nul|prn|aux|com[1-9]|lpt[1-9])$/i.test(value), "LAB_OPERATION_ID");
  return value;
}
function safeDirectory(directory, create = false) {
  const resolved = path.resolve(directory);
  if (!fs.existsSync(resolved) && create) fs.mkdirSync(resolved, { mode: 0o700 });
  const stat = fs.lstatSync(resolved);
  check(stat.isDirectory() && !stat.isSymbolicLink() &&
    samePath(fs.realpathSync(resolved), path.join(fs.realpathSync(path.dirname(resolved)), path.basename(resolved))),
    "LAB_DIRECTORY_BOUNDARY");
  return resolved;
}
function regular(file, limit) {
  const absolute = path.resolve(file);
  const parent = safeDirectory(path.dirname(absolute));
  const before = fs.lstatSync(absolute);
  check(before.isFile() && !before.isSymbolicLink() && before.nlink === 1 && before.size <= limit &&
    samePath(fs.realpathSync(absolute), path.join(fs.realpathSync(parent), path.basename(absolute))), "LAB_FILE_BOUNDARY");
  const handle = fs.openSync(absolute, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const opened = fs.fstatSync(handle);
    check(before.dev === opened.dev && before.ino === opened.ino && opened.size === before.size, "LAB_FILE_CHANGED");
    const bytes = fs.readFileSync(handle);
    const after = fs.fstatSync(handle);
    check(bytes.length === before.size && after.size === before.size && after.mtimeMs === before.mtimeMs &&
      after.ctimeMs === before.ctimeMs, "LAB_FILE_CHANGED");
    return bytes;
  } finally { fs.closeSync(handle); }
}

function publish(file, bytes, mode = 0o600) {
  const absolute = path.resolve(file);
  safeDirectory(path.dirname(absolute));
  const handle = fs.openSync(absolute, "wx", mode);
  try { fs.writeFileSync(handle, bytes); fs.fsyncSync(handle); } finally { fs.closeSync(handle); }
}
function writeJson(file, value) { publish(file, canonical(value) + "\n"); }
function readJson(file, limit = 2 * 1024 * 1024) { return JSON.parse(regular(file, limit).toString("utf8")); }
const fileProof = bytes => ({ bytes: bytes.length, sha256: sha256(bytes) });
module.exports = { check, sha256, canonical, digest, readyId, safeDirectory, regular, publish, writeJson, readJson, fileProof };
