"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { check, safeDirectory, regular, fileProof, canonical, publish, readyId, readJson } = require("./local-files.cjs");

const maxPayload = 48 * 1024 * 1024;
const maxArchive = 64 * 1024 * 1024;
const memberName = /^(?:checkpoint\.json|database\.dump|object-[0-9]{6}\.bin)$/;
const reusableArtifacts = operation => {
  const posix = require("./lab.cjs").artifactMount + "/operations/" + readyId(operation.id);
  return {
    payload: posix + "/payload", encrypted: posix + "/sealed.7z", copy: posix + "/independent/restore.7z",
    local: path.join(operation.directory, "sealed.7z"),
    independent: path.join(operation.directory, "independent", "restore.7z"),
  };
};

function custody(input) {
  check(input && input.state !== "CLOSED", "LAB_CUSTODY_CLOSED");
  check(input.state === "CONFIRMED" && typeof input.password === "string" && typeof input.confirmation === "string" &&
    input.password === input.confirmation && Buffer.byteLength(input.password) >= 1 && Buffer.byteLength(input.password) <= 255 &&
    !/[\u0000-\u001f\u007f]/.test(input.password), "LAB_CUSTODY_UNCONFIRMED");
  return Buffer.from(input.password, "utf8");
}

async function devtestArchiveCustody(vault, initialize) {
  return vault.withLock(async () => {
    const saved = await vault.load();
    let password;
    if (saved !== null) {
      const match = /^archive-v1:([A-Za-z0-9_-]+)$/.exec(saved);
      check(match, "LAB_CUSTODY_UNCONFIRMED");
      const bytes = Buffer.from(match[1], "base64url");
      try {
        check(bytes.toString("base64url") === match[1], "LAB_CUSTODY_UNCONFIRMED");
        password = bytes.toString("utf8");
        check(Buffer.from(password).equals(bytes), "LAB_CUSTODY_UNCONFIRMED");
      } finally { bytes.fill(0); }
    } else {
      check(typeof initialize === "function", "LAB_CUSTODY_UNCONFIRMED");
      password = await initialize();
    }
    const confirmation = { state: "CONFIRMED", password, confirmation: password };
    const bytes = custody(confirmation);
    try {
      if (saved === null) await vault.save("archive-v1:" + bytes.toString("base64url"));
    } finally { bytes.fill(0); }
    return confirmation;
  });
}

function safeNames(names) {
  check(Array.isArray(names) && names.length >= 2 && names.length <= 2048 &&
    names.every(name => typeof name === "string" && memberName.test(name)) &&
    names.includes("checkpoint.json") && names.includes("database.dump") && new Set(names).size === names.length,
    "LAB_ARCHIVE_MEMBER_BOUNDARY");
}
function invoke(lab, args, password, twice = false, cwd) {
  const suffix = Buffer.from("\n");
  const input = twice ? Buffer.concat([password, suffix, password, suffix]) : Buffer.concat([password, suffix]);
  try {
    const result = lab.archive(args, input, cwd);
    if (result.error?.code === "ENOBUFS") throw Error("LAB_SUBPROCESS_OUTPUT_BOUND");
    check(!result.error && result.status !== null, "LAB_CODEC_INTERRUPTED");
    check(result.status === 0, "LAB_ARCHIVE_AUTH_OR_FORMAT");
    return result.stdout;
  } finally { input.fill(0); }
}

function parseArchiveListing(text) {
  const divider = /^----------\r?$/m;
  const marker = divider.exec(text);
  check(marker && /(?:^|\n)Type = 7z\r?(?:\n|$)/.test(text.slice(0, marker.index)), "LAB_ARCHIVE_LAYOUT");
  const body = text.slice(marker.index + marker[0].length).trim();
  const members = new Map();
  let total = 0;
  for (const lines of body.split(/\r?\n\r?\n/)) {
    const entries = lines.split(/\r?\n/).map(line => /^([^=]+?) = (.*)$/.exec(line));
    check(entries.every(Boolean) && new Set(entries.map(match => match[1])).size === entries.length, "LAB_ARCHIVE_LAYOUT");
    const fields = Object.fromEntries(entries.map(match => [match[1], match[2]]));
    const size = Number(fields.Size);
    check(memberName.test(fields.Path ?? "") && !members.has(fields.Path) &&
      /^(?:0|[1-9]\d*)$/.test(fields.Size ?? "") && Number.isSafeInteger(size) &&
      (fields.Folder === undefined || fields.Folder === "-") &&
      !Object.keys(fields).some(key => /link|alternate stream|anti/i.test(key)) &&
      !/(?:^|\s)[bcdlps][rwxst-]{9}(?:$|\s)/i.test(fields.Attributes ?? "") &&
      !/^D/.test(fields.Attributes ?? "") &&
      (size === 0 || (fields.Encrypted === "+" && /\b7zAES\b/.test(fields.Method ?? ""))), "LAB_ARCHIVE_MEMBER_BOUNDARY");
    total += size;
    check(total <= maxPayload, "LAB_ARCHIVE_PAYLOAD_BOUND");
    members.set(fields.Path, size);
  }
  safeNames([...members.keys()]);
  return members;
}
function listVerified(lab, archive, password, expected) {
  const list = invoke(lab, ["l", "-slt", archive], password).toString("utf8");
  const inventory = parseArchiveListing(list);
  check(inventory.size === Object.keys(expected).length &&
    [...inventory].every(([name, bytes]) => expected[name]?.bytes === bytes), "LAB_ARCHIVE_MEMBER_MISMATCH");
  invoke(lab, ["t", archive], password);
  return inventory;
}
function verifyEncryptedHeader(lab, archive) {
  const result = lab.archive(["l", "-slt", archive], Buffer.from("\n\n"));
  check(!result.error && result.status === 2, "LAB_ARCHIVE_HEADERS_NOT_ENCRYPTED");
}
function preflightCodec(lab) {
  const result = lab.archive(["i"], Buffer.alloc(0));
  check(result.status === 0 && !result.error && result.stdout.toString("utf8").includes("7-Zip (a) 25.01"), "LAB_CODEC_NOT_READY");
  return { algorithm: "7z AES-256", binary: "7-Zip 25.01", custody: "CONFIRMED_STDIN" };
}
function inspectSealed(lab, operation, expected, password) {
  const paths = reusableArtifacts(operation);
  const bytes = regular(paths.local, maxArchive);
  verifyEncryptedHeader(lab, paths.encrypted);
  listVerified(lab, paths.encrypted, password, expected);
  return { ...fileProof(bytes), encryptedHeaders: true, algorithm: "7z AES-256" };
}
function seal(lab, operation, expected, password) {
  const paths = reusableArtifacts(operation);
  const names = Object.keys(expected).sort();
  safeNames(names);
  check(!fs.existsSync(paths.local), "LAB_SEALED_ARCHIVE_EXISTS");
  invoke(lab, ["a", "-t7z", "-mhe=on", "-mx=1", "-ms=off", "-p", paths.encrypted, ...names],
    password, true, paths.payload);
  return inspectSealed(lab, operation, expected, password);
}
function copyIndependently(operation, sealed) {
  const paths = reusableArtifacts(operation);
  const bytes = regular(paths.local, maxArchive);
  check(fileProof(bytes).sha256 === sealed.sha256 && bytes.length === sealed.bytes, "LAB_SEALED_ARCHIVE_DRIFT");
  safeDirectory(path.dirname(paths.independent), true);
  publish(paths.independent, bytes);
  return verifyCopy(operation, sealed);
}
function verifyCopy(operation, sealed) {
  const paths = reusableArtifacts(operation);
  const a = fs.statSync(paths.local), b = fs.statSync(paths.independent);
  check(a.dev !== b.dev || a.ino !== b.ino, "LAB_INDEPENDENT_CIPHER_MISMATCH");
  return readIndependent(operation, sealed);
}
function readIndependent(operation, sealed) {
  const bytes = regular(reusableArtifacts(operation).independent, maxArchive);
  const proof = fileProof(bytes);
  check(proof.bytes === sealed.bytes && proof.sha256 === sealed.sha256, "LAB_INDEPENDENT_CIPHER_MISMATCH");
  return { ...proof, checkpointId: operation.id, copyId: operation.id + "-laboratory-copy",
    provenance: "SEPARATE_LOCAL_LAB_COPY", driveDownload: "NOT_EXECUTED", synthetic: true };
}
async function verifyDriveArchive(drive, fileId, expected) {
  check(typeof fileId === "string" && /^[A-Za-z0-9_-]{10,160}$/.test(fileId) &&
    typeof expected?.sha256 === "string" && /^[a-f0-9]{64}$/.test(expected.sha256) &&
    Number.isSafeInteger(expected.bytes) && expected.bytes > 0 && expected.bytes <= maxArchive, "LAB_DRIVE_FILE_UNVERIFIED");
  const { archive, revision, fileId: providerFileId = fileId } = await drive.download(fileId, expected);
  check(/^[A-Za-z0-9_-]{10,160}$/.test(providerFileId) && /^[A-Za-z0-9_-]{10,160}$/.test(revision),
    "LAB_DRIVE_FILE_UNVERIFIED");
  const proof = fileProof(archive);
  check(proof.bytes === expected.bytes && proof.sha256 === expected.sha256, "LAB_INDEPENDENT_CIPHER_MISMATCH");
  return { archive, revision, proof, providerFileId };
}
async function readDriveCopy(operation, sealed, drive, create = false) {
  const paths = reusableArtifacts(operation);
  const identityPath = path.join(operation.directory, "drive-copy.json");
  const binding = { operationId: operation.id, folderId: operation.driveFolder, archiveSha256: sealed.sha256, bytes: sealed.bytes };
  check(drive.folderId === operation.driveFolder, "LAB_DRIVE_FOLDER_UNVERIFIED");
  let identity;
  if (!fs.existsSync(identityPath) && create) {
    const fileId = await drive.reserve(operation.id);
    check(/^[A-Za-z0-9_-]{10,160}$/.test(fileId), "LAB_DRIVE_FILE_UNVERIFIED");
    identity = { ...binding, fileId };
    operation.verifyDirectory();
    publish(identityPath, canonical(identity) + "\n");
    operation.verifyDirectory([identityPath, paths.local]);
    const encrypted = regular(paths.local, maxArchive);
    check(canonical(fileProof(encrypted)) === canonical({ bytes: sealed.bytes, sha256: sealed.sha256 }), "LAB_SEALED_ARCHIVE_DRIFT");
    try { await drive.upload(fileId, operation.id, encrypted); }
    catch { /* The same file ID may already be present. Only read it back. */ }
  } else {
    operation.verifyDirectory([identityPath]);
    identity = readJson(identityPath);
  }
  const { fileId, ...stored } = identity;
  check(canonical(stored) === canonical(binding) && /^[A-Za-z0-9_-]{10,160}$/.test(fileId), "LAB_DRIVE_FILE_UNVERIFIED");
  const { archive, revision, proof, providerFileId } = await verifyDriveArchive(drive, fileId, sealed);
  safeDirectory(path.dirname(paths.independent), true);
  if (!fs.existsSync(paths.independent)) publish(paths.independent, archive);
  operation.verifyDirectory([identityPath, paths.independent]);
  check(canonical(fileProof(regular(paths.independent, maxArchive))) === canonical(proof), "LAB_INDEPENDENT_CIPHER_MISMATCH");
  return { ...proof, checkpointId: operation.id, copyId: operation.id + "-drive-copy",
    provenance: drive.assisted ? "ASSISTED_DRIVE_DOWNLOAD" : "VERIFIED_DRIVE_DOWNLOAD",
    driveDownload: drive.assisted ? "OPERATOR_ATTESTED" : "VERIFIED", fileId: providerFileId, revision,
    synthetic: !operation.captureSource };
}
function openCopy(lab, operation, proof, expected, password) {
  const paths = reusableArtifacts(operation);
  const before = fileProof(regular(paths.independent, maxArchive));
  check(canonical(before) === canonical({ bytes: proof.bytes, sha256: proof.sha256 }) &&
    proof.checkpointId === operation.id && proof.provenance ===
    (operation.driveFolder ? operation.assistedDrive ? "ASSISTED_DRIVE_DOWNLOAD" : "VERIFIED_DRIVE_DOWNLOAD" :
      "SEPARATE_LOCAL_LAB_COPY"), "LAB_INDEPENDENT_CIPHER_MISMATCH");
  const inventory = listVerified(lab, paths.copy, password, expected);
  const extracted = Object.create(null);
  for (const [member] of inventory) {
    // Always stream literal allowlisted entries. 7-Zip never extracts paths onto the filesystem.
    const bytes = invoke(lab, ["x", "-so", "-spd", paths.copy, member], password);
    check(canonical(fileProof(bytes)) === canonical(expected[member]), "LAB_DECRYPTED_MEMBER_HASH");
    extracted[member] = bytes;
  }
  check(canonical(before) === canonical(fileProof(regular(paths.independent, maxArchive))), "LAB_ARCHIVE_CHANGED_DURING_OPEN");
  return extracted;
}

module.exports = {
  custody, devtestArchiveCustody, parseArchiveListing, preflightCodec, seal, inspectSealed, copyIndependently, verifyCopy, readIndependent, readDriveCopy, verifyDriveArchive, openCopy, safeNames, maxPayload,
};
