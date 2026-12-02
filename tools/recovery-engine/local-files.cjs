"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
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
const windows = process.platform === "win32";
const samePath = (a, b) => windows ? a.toLowerCase() === b.toLowerCase() : a === b;

function readyId(value) {
  check(typeof value === "string" && /^[a-z][a-z0-9_]{2,29}$/.test(value) &&
    !/^(?:con|nul|prn|aux|com[1-9]|lpt[1-9])$/i.test(value), "LAB_OPERATION_ID");
  return value;
}
function checkedPath(value) {
  const resolved = path.resolve(value);
  // Docker Desktop's bind is confined to a local Win32 drive. Exclude device/UNC, ADS and ambiguous components.
  check(!windows || /^[a-z]:\\/i.test(resolved) &&
    resolved.slice(3).split("\\").every(part => !part || !/[:. ]$|:/.test(part)), "LAB_PATH_SYNTAX");
  return resolved;
}
function directoryStat(directory) {
  const root = path.parse(directory).root;
  const components = path.relative(root, directory).split(path.sep).filter(Boolean);
  let current = root;
  let stat = fs.lstatSync(current, { bigint: true });
  for (const component of components) {
    current = path.join(current, component);
    stat = fs.lstatSync(current, { bigint: true });
    check(stat.isDirectory() && !stat.isSymbolicLink() &&
      samePath(fs.realpathSync.native(current), current), "LAB_DIRECTORY_BOUNDARY");
  }
  return stat;
}
function safeDirectory(directory, create = false) {
  const resolved = checkedPath(directory);
  if (!fs.existsSync(resolved) && create) {
    directoryStat(path.dirname(resolved));
    try { fs.mkdirSync(resolved, { mode: 0o700 }); }
    catch (error) { if (error.code !== "EEXIST") throw error; }
  }
  directoryStat(resolved);
  return resolved;
}
function pinDirectory(directory) {
  const absolute = checkedPath(directory);
  const current = directoryStat(absolute);
  return () => {
    const next = directoryStat(absolute);
    check(next.dev === current.dev && next.ino === current.ino, "LAB_DIRECTORY_IDENTITY_CHANGED");
  };
}
function windowsPath(action, root, targets) {
  const executable = path.join(process.env.SystemRoot || "C:\\Windows", "System32/WindowsPowerShell/v1.0/powershell.exe");
  const command = Buffer.from(require("./windows-path.cjs"), "utf16le").toString("base64");
  const result = spawnSync(executable, ["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", command], {
    input: JSON.stringify({ root, targets, create: action === "Create" }), shell: false, windowsHide: true, timeout: 10_000,
    maxBuffer: 8 * 1024, encoding: "utf8",
    env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, PATH: process.env.PATH },
  });
  const resultCode = result.stdout?.trim();
  check(result.status === 0 && resultCode === "OK",
    /^LAB_WINDOWS_[A-Z_]+$/.test(resultCode ?? "") ? resultCode : "LAB_WINDOWS_PATH_UNVERIFIABLE");
}
function inRoot(root, value) {
  const relative = path.relative(root, value);
  return relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
}
function privatePaths(root, targets = [], create = false) {
  const absolute = checkedPath(root);
  const files = targets.map(checkedPath);
  check(files.every(file => inRoot(absolute, file)), "LAB_PRIVATE_PATH_BOUNDARY");
  if (windows) {
    windowsPath(create ? "Create" : "Inspect", absolute, files);
    safeDirectory(absolute);
  } else {
    safeDirectory(absolute, create);
    for (const file of [absolute, ...files]) {
      directoryStat(path.dirname(file));
      const stat = fs.lstatSync(file);
      check(!stat.isSymbolicLink() && samePath(fs.realpathSync.native(file), file) &&
        stat.uid === process.getuid() && (stat.mode & 0o077) === 0, "LAB_PRIVATE_PERMISSIONS");
    }
  }
  return absolute;
}

function fileStat(absolute) {
  const current = fs.lstatSync(absolute, { bigint: true });
  check(current.isFile() && !current.isSymbolicLink() && current.nlink === 1n &&
    samePath(fs.realpathSync.native(absolute), absolute), "LAB_FILE_BOUNDARY");
  return current;
}
function sameFile(expected, actual) { return expected.dev === actual.dev && expected.ino === actual.ino; }
function pinFile(file) {
  const absolute = checkedPath(file);
  const checkParent = pinDirectory(path.dirname(absolute));
  const before = fileStat(absolute);
  return () => {
    checkParent();
    const after = fileStat(absolute);
    check(sameFile(before, after) && before.size === after.size && before.mtimeNs === after.mtimeNs &&
      before.ctimeNs === after.ctimeNs, "LAB_FILE_CHANGED");
  };
}
function regular(file, limit) {
  const absolute = checkedPath(file);
  const checkParent = pinDirectory(path.dirname(absolute));
  const before = fileStat(absolute);
  check(before.size <= BigInt(limit), "LAB_FILE_BOUNDARY");
  const handle = fs.openSync(absolute, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const opened = fs.fstatSync(handle, { bigint: true });
    check(sameFile(before, opened) && fileStat(absolute).ino === opened.ino && opened.size === before.size, "LAB_FILE_CHANGED");
    checkParent();
    const bytes = fs.readFileSync(handle);
    const after = fs.fstatSync(handle, { bigint: true });
    checkParent();
    check(sameFile(before, fileStat(absolute)) && BigInt(bytes.length) === before.size && after.size === before.size &&
      after.mtimeNs === before.mtimeNs && after.ctimeNs === before.ctimeNs, "LAB_FILE_CHANGED");
    return bytes;
  } finally { fs.closeSync(handle); }
}

function publish(file, bytes, mode = 0o600) {
  const absolute = checkedPath(file);
  const checkParent = pinDirectory(path.dirname(absolute));
  const handle = fs.openSync(absolute, "wx", mode);
  try {
    const opened = fs.fstatSync(handle, { bigint: true });
    checkParent();
    check(sameFile(opened, fileStat(absolute)), "LAB_FILE_CHANGED");
    fs.writeFileSync(handle, bytes);
    fs.fsyncSync(handle);
    checkParent();
    check(sameFile(opened, fileStat(absolute)), "LAB_FILE_CHANGED");
  } finally { fs.closeSync(handle); }
}
function writeJson(file, value) { publish(file, canonical(value) + "\n"); }
function readJson(file, limit = 2 * 1024 * 1024) { return JSON.parse(regular(file, limit).toString("utf8")); }
const fileProof = bytes => ({ bytes: bytes.length, sha256: sha256(bytes) });
module.exports = { check, sha256, canonical, digest, readyId, safeDirectory, pinDirectory, pinFile, privatePaths, regular, publish, writeJson, readJson, fileProof };
