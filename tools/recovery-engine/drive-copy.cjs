"use strict";

const { check, fileProof } = require("./local-files.cjs");

const api = "https://www.googleapis.com";
const archiveType = "application/x-7z-compressed";
const idPattern = /^[A-Za-z0-9_-]{10,160}$/;
const meta = "id,parents,trashed,size,sha256Checksum,headRevisionId,mimeType,capabilities(canDownload)";
const maxJsonBytes = 64 * 1024;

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

/** Separate create and download calls for an encrypted binary at a fixed Drive folder ID. */
function createDriveCopy({ folderId, writeCredential, readCredential, request = fetch }) {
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
  return Object.freeze({
    folderId,
    async reserve() {
      const { ids } = await json(await send(`${api}/drive/v3/files/generateIds?count=1&space=drive&type=files`, writeCredential));
      check(ids?.length === 1 && idPattern.test(ids[0]), "LAB_DRIVE_FILE_UNVERIFIED");
      return ids[0];
    },
    async upload(fileId, operationId, archive) {
      check(idPattern.test(fileId) && /^[a-z][a-z0-9_]{2,29}$/.test(operationId), "LAB_DRIVE_FILE_UNVERIFIED");
      const fields = encodeURIComponent("id,mimeType,trashed,capabilities(canAddChildren)");
      const folder = await json(await send(`${api}/drive/v3/files/${folderId}?fields=${fields}&supportsAllDrives=true`, writeCredential));
      check(folder.id === folderId && folder.trashed === false && folder.mimeType === "application/vnd.google-apps.folder" &&
        folder.capabilities?.canAddChildren === true, "LAB_DRIVE_FOLDER_UNVERIFIED");
      await requirePrivate(folderId, writeCredential);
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

module.exports = { createDriveCopy };
