"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { check, canonical, fileProof, pinDirectory, publish, readyId, regular, safeDirectory } = require("./local-files.cjs");

const api = "https://www.googleapis.com";
const archiveType = "application/x-7z-compressed";
const idPattern = /^[A-Za-z0-9_-]{10,160}$/;
const meta = "id,parents,trashed,size,sha256Checksum,headRevisionId,mimeType,capabilities(canDownload)";
const maxJsonBytes = 64 * 1024;
const driveScope = "https://www.googleapis.com/auth/drive.file";
const tokenEndpoint = "https://oauth2.googleapis.com/token";
const privateValue = value => typeof value === "string" && /^[\x21-\x7e]{1,2048}$/.test(value);

async function bytes(response, limit) {
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body ?? []) {
    length += chunk.length;
    check(length <= limit, "LAB_DRIVE_RESPONSE_LIMIT");
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks, length);
}

function readGrant(value) {
  if (!value) throw Error("LAB_DRIVE_GRANT_REQUIRED");
  let grant;
  try { grant = JSON.parse(value); } catch { throw Error("LAB_DRIVE_GRANT_INVALID"); }
  check(grant && Object.keys(grant).sort().join() === "clientId,clientSecret,folderId,refreshToken" &&
    typeof grant.folderId === "string" && idPattern.test(grant.folderId) &&
    typeof grant.clientId === "string" && /^[a-zA-Z0-9-]{1,200}\.apps\.googleusercontent\.com$/.test(grant.clientId) &&
    privateValue(grant.clientSecret) && privateValue(grant.refreshToken), "LAB_DRIVE_GRANT_INVALID");
  return grant;
}

/** Refresh only against Google. Keep the provider access token in process memory until its provider expiry. */
async function createSavedDevtestDriveCopy({ vault, request = fetch, grantInput, now = Date.now }) {
  const grant = readGrant(grantInput ?? await vault.load());
  let cached, inFlight;
  const refresh = async () => {
    try {
      const body = new URLSearchParams({ client_id: grant.clientId, client_secret: grant.clientSecret,
        refresh_token: grant.refreshToken, grant_type: "refresh_token" });
      const response = await request(tokenEndpoint, { method: "POST", redirect: "error", signal: AbortSignal.timeout(30_000),
        headers: { "content-type": "application/x-www-form-urlencoded" }, body });
      if (!response.ok) throw Error("LAB_DRIVE_GRANT_UNAVAILABLE");
      const token = JSON.parse((await bytes(response, maxJsonBytes)).toString("utf8"));
      // A replacement refresh token is not accepted silently. It would require persisting a new grant.
      check(token.token_type === "Bearer" && token.scope === driveScope && token.refresh_token === undefined &&
        privateValue(token.access_token) && Number.isSafeInteger(token.expires_in) && token.expires_in > 0 &&
        Number.isSafeInteger(now() + token.expires_in * 1000), "LAB_DRIVE_GRANT_UNAVAILABLE");
      cached = { token: token.access_token, expiresAt: now() + token.expires_in * 1000 };
      return cached.token;
    } catch { throw Error("LAB_DRIVE_GRANT_UNAVAILABLE"); }
  };
  const credential = () => {
    if (cached && now() < cached.expiresAt) return Promise.resolve(cached.token);
    inFlight ??= refresh().finally(() => { inFlight = undefined; });
    return inFlight;
  };
  const drive = createDriveCopy({ folderId: grant.folderId, writeCredential: credential, readCredential: credential, request,
    expectedFolderName: "Report & Track Development Test Backups" });
  if (grantInput !== undefined) {
    await drive.checkFolder();
    await vault.withLock(() => vault.save(JSON.stringify(grant)));
  }
  return drive;
}

/** Separate create and download calls for an encrypted binary at a fixed Drive folder ID. */
function createDriveCopy({ folderId, writeCredential, readCredential, request = fetch, expectedFolderName }) {
  check(idPattern.test(folderId), "LAB_DRIVE_FOLDER_UNVERIFIED");
  async function send(url, credential, init = {}) {
    const token = await credential();
    check(typeof token === "string" && /^[\x21-\x7e]{1,8192}$/.test(token), "LAB_DRIVE_CREDENTIAL_UNAVAILABLE");
    return request(url, {
      ...init, redirect: "error", signal: AbortSignal.timeout(init.body ? 120_000 : 30_000),
      headers: { ...init.headers, authorization: "Bearer " + token },
    });
  }
  async function json(response) {
    check(response.ok, "LAB_DRIVE_REQUEST_FAILED");
    return JSON.parse((await bytes(response, maxJsonBytes)).toString("utf8"));
  }
  async function requirePrivate(id, credential) {
    const fields = encodeURIComponent("nextPageToken,permissions(type,role,deleted)");
    const sharing = await json(await send(`${api}/drive/v3/files/${id}/permissions?fields=${fields}&supportsAllDrives=true&pageSize=100`, credential));
    check(!sharing.nextPageToken && Array.isArray(sharing.permissions) && sharing.permissions.length > 0 &&
      sharing.permissions.every(permission => permission.type === "user" && permission.deleted !== true &&
        ["owner", "organizer", "fileOrganizer", "writer", "commenter", "reader"].includes(permission.role)),
    "LAB_DRIVE_PRIVATE_ACCESS_UNVERIFIED");
  }
  async function describe(fileId, expected) {
    const details = await json(await send(`${api}/drive/v3/files/${fileId}?fields=${encodeURIComponent(meta)}&supportsAllDrives=true`, readCredential));
    check(details.id === fileId && details.trashed === false && details.parents?.length === 1 &&
      details.parents[0] === folderId && details.mimeType === archiveType && details.capabilities?.canDownload === true &&
      details.size === String(expected.bytes) && details.sha256Checksum === expected.sha256 &&
      typeof details.headRevisionId === "string" && idPattern.test(details.headRevisionId), "LAB_DRIVE_FILE_UNVERIFIED");
    return details;
  }
  async function checkFolder() {
    const fields = encodeURIComponent("id,name,mimeType,trashed,capabilities(canAddChildren)");
    const folder = await json(await send(`${api}/drive/v3/files/${folderId}?fields=${fields}&supportsAllDrives=true`, writeCredential));
    check(folder.id === folderId && folder.trashed === false && folder.mimeType === "application/vnd.google-apps.folder" &&
      (!expectedFolderName || folder.name === expectedFolderName) && folder.capabilities?.canAddChildren === true, "LAB_DRIVE_FOLDER_UNVERIFIED");
    await requirePrivate(folderId, writeCredential);
  }
  return Object.freeze({
    folderId, checkFolder,
    async reserve() {
      const { ids } = await json(await send(`${api}/drive/v3/files/generateIds?count=1&space=drive&type=files`, writeCredential));
      check(ids?.length === 1 && idPattern.test(ids[0]), "LAB_DRIVE_FILE_UNVERIFIED");
      return ids[0];
    },
    async upload(fileId, operationId, archive) {
      check(idPattern.test(fileId) && /^[a-z][a-z0-9_]{2,29}$/.test(operationId), "LAB_DRIVE_FILE_UNVERIFIED");
      await checkFolder();
      const headers = { "content-type": "application/json", "x-upload-content-type": archiveType, "x-upload-content-length": String(archive.length) };
      const init = await send(`${api}/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id`, writeCredential, {
        method: "POST", headers, body: JSON.stringify({ id: fileId, name: operationId + ".7z", mimeType: archiveType, parents: [folderId] }),
      });
      check(init.ok, "LAB_DRIVE_REQUEST_FAILED");
      const session = new URL(init.headers.get("location") ?? "");
      check(session.origin === api && !session.username && !session.password && !session.hash &&
        session.pathname === "/upload/drive/v3/files" && session.searchParams.has("upload_id"), "LAB_DRIVE_UPLOAD_LOCATION_UNVERIFIED");
      const uploaded = await json(await send(session.href, writeCredential, {
        method: "PUT", headers: { "content-type": archiveType, "content-length": String(archive.length) }, body: archive,
      }));
      check(uploaded.id === fileId, "LAB_DRIVE_FILE_UNVERIFIED");
    },
    async download(fileId, expected) {
      check(idPattern.test(fileId), "LAB_DRIVE_FILE_UNVERIFIED");
      const before = await describe(fileId, expected);
      await requirePrivate(fileId, readCredential);
      const response = await send(`${api}/drive/v3/files/${fileId}?alt=media&supportsAllDrives=true`, readCredential);
      check(response.ok, "LAB_DRIVE_REQUEST_FAILED");
      const archive = await bytes(response, expected.bytes);
      const proof = fileProof(archive);
      const after = await describe(fileId, expected);
      await requirePrivate(fileId, readCredential);
      check(proof.bytes === expected.bytes && proof.sha256 === expected.sha256 &&
        after.headRevisionId === before.headRevisionId, "LAB_INDEPENDENT_CIPHER_MISMATCH");
      return { archive, revision: after.headRevisionId };
    },
  });
}

/** Upload through the existing desktop mount, and read bytes through the connected Drive session. */
function createSyncedDevtestDriveCopy({ folderId, session,
  synchronizedFolder = "G:\\My Drive\\Report & Track Development Test Backups" }) {
  const name = "Report & Track Development Test Backups";
  check(idPattern.test(folderId) && path.basename(synchronizedFolder) === name, "LAB_DRIVE_FOLDER_UNVERIFIED");
  check(["folder", "findFile", "download"].every(method => typeof session?.[method] === "function"),
    "LAB_DRIVE_CONNECTED_SESSION_REQUIRED");
  const directory = safeDirectory(synchronizedFolder);
  const pin = pinDirectory(directory);
  const privateAccess = permissions => Array.isArray(permissions) && permissions.length > 0 &&
    permissions.every(row => row?.type === "user" && row.deleted !== true) &&
    permissions.some(row => row.role === "owner");
  const checkFolder = async () => {
    const folder = await session.folder(folderId);
    check(folder?.id === folderId && folder.name === name && folder.trashed === false &&
      folder.canAddChildren === true && privateAccess(folder.permissions), "LAB_DRIVE_FOLDER_UNVERIFIED");
    pin();
  };
  const lookup = async (archiveName, expected) => {
    await checkFolder();
    const matches = await session.findFile(folderId, archiveName);
    check(Array.isArray(matches) && matches.length === 1, "LAB_DRIVE_SYNC_PENDING_OR_AMBIGUOUS");
    const file = matches[0];
    check(file?.name === archiveName && idPattern.test(file.id) && idPattern.test(file.revision) &&
      file.parents?.length === 1 && file.parents[0] === folderId && file.trashed === false &&
      file.canDownload === true && privateAccess(file.permissions) &&
      file.size === expected.bytes && file.sha256 === expected.sha256, "LAB_DRIVE_FILE_UNVERIFIED");
    return file;
  };
  return Object.freeze({
    folderId, checkFolder,
    async reserve(operationId) { return readyId(operationId); },
    async upload(reserved, operationId, archive) {
      check(reserved === readyId(operationId), "LAB_DRIVE_FILE_UNVERIFIED");
      await checkFolder();
      const file = path.join(directory, reserved + ".7z");
      if (!fs.existsSync(file)) publish(file, archive);
      const proof = fileProof(regular(file, archive.length));
      check(canonical(proof) === canonical(fileProof(archive)), "LAB_DRIVE_SYNC_CONFLICT");
      pin();
    },
    async download(reserved, expected) {
      const archiveName = readyId(reserved) + ".7z";
      const before = await lookup(archiveName, expected);
      const archive = await session.download(before.id, expected.bytes);
      check(Buffer.isBuffer(archive) && canonical(fileProof(archive)) === canonical(expected),
        "LAB_INDEPENDENT_CIPHER_MISMATCH");
      const after = await lookup(archiveName, expected);
      check(after.id === before.id && after.revision === before.revision, "LAB_INDEPENDENT_CIPHER_MISMATCH");
      return { fileId: after.id, revision: after.revision, archive };
    },
  });
}

module.exports = { createDriveCopy, createSavedDevtestDriveCopy, createSyncedDevtestDriveCopy };
