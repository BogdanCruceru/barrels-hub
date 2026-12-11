"use strict";

const { closeSync, lstatSync, openSync } = require("node:fs");
const { isAbsolute } = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const questionsPath = "/api/v1/help/questions";
const turnNanos = 116_200_000;
const maxSlots = 4;
const uuid = value => typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

function connect(file) {
  if (!isAbsolute(file) || !lstatSync(file).isFile()) throw new Error("physical_window_file");
  const db = new DatabaseSync(file);
  db.exec("PRAGMA busy_timeout = 2000; PRAGMA synchronous = FULL;");
  return db;
}

function atomically(db, work) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

// Provision once in the executor's private persistent directory, with AI OFF.
function createPhysicalWindow(file, { id, opensAt, closesAt, slots }) {
  if (!isAbsolute(file) || !uuid(id) || !Number.isSafeInteger(opensAt) || !Number.isSafeInteger(closesAt) ||
      closesAt <= opensAt || !Array.isArray(slots) || slots.length !== maxSlots || !slots.every(entry =>
        entry && ["android", "iphone"].includes(entry.device) && uuid(entry.userId) && uuid(entry.sessionId)) ||
      new Set(slots.map(entry => entry.device)).size !== 2) throw new Error("physical_window_configuration");
  const familyOwners = new Map();
  for (const entry of slots) {
    const family = entry.sessionId.toLowerCase(), identity = entry.device + "/" + entry.userId.toLowerCase();
    if (familyOwners.has(family) && familyOwners.get(family) !== identity) throw new Error("physical_window_configuration");
    familyOwners.set(family, identity);
  }
  closeSync(openSync(file, "wx", 0o600));
  const db = connect(file);
  try {
    atomically(db, () => {
      db.exec(`CREATE TABLE window (
        id TEXT PRIMARY KEY, opens_at INTEGER NOT NULL, closes_at INTEGER NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('prepared', 'armed', 'stopped'))
      ) STRICT;
      CREATE TABLE slot (
        position INTEGER PRIMARY KEY CHECK(position BETWEEN 1 AND ${maxSlots}),
        device TEXT NOT NULL CHECK(device IN ('android','iphone')),
        user_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        request_id TEXT UNIQUE COLLATE NOCASE,
        admitted_at INTEGER,
        reserved_nanos INTEGER CHECK(reserved_nanos = ${turnNanos}),
        charged_nanos INTEGER CHECK(charged_nanos BETWEEN 0 AND reserved_nanos),
        CHECK((request_id IS NULL) = (admitted_at IS NULL)),
        CHECK((request_id IS NULL) = (reserved_nanos IS NULL)),
        CHECK(request_id IS NOT NULL OR charged_nanos IS NULL)
      ) STRICT;
      CREATE UNIQUE INDEX one_in_flight ON slot((1)) WHERE request_id IS NOT NULL AND charged_nanos IS NULL;`);
      db.prepare("INSERT INTO window VALUES (?, ?, ?, 'prepared')").run(id, opensAt, closesAt);
      const put = db.prepare("INSERT INTO slot(position,device,user_id,session_id) VALUES (?,?,?,?)");
      slots.forEach((entry, index) => put.run(index + 1, entry.device, entry.userId.toLowerCase(), entry.sessionId.toLowerCase()));
    });
  } finally { db.close(); }
}

// This file is an admission receipt. Identity, device channel and the reconciled
// balance come from the trusted executor after existing authentication.
function openPhysicalWindow(file, id, clock = Date.now) {
  if (!uuid(id)) throw new Error("physical_window_identity");
  const db = connect(file);
  const windowRow = () => db.prepare("SELECT * FROM window WHERE id=?").get(id);
  const pending = () => db.prepare("SELECT request_id FROM slot WHERE request_id IS NOT NULL AND charged_nanos IS NULL").get();
  const active = (row, now) => now >= row.opens_at && now < row.closes_at;
  const stop = () => db.prepare("UPDATE window SET state='stopped' WHERE id=?").run(id);
  try {
    if (!windowRow() || db.prepare("SELECT count(*) AS count FROM slot").get().count !== maxSlots) {
      throw new Error("physical_window_identity");
    }
  } catch (error) { db.close(); throw error; }
  return {
    arm() {
      return atomically(db, () => {
        const row = windowRow();
        if (row.state !== "prepared" || !active(row, clock())) return false;
        db.prepare("UPDATE window SET state='armed' WHERE id=?").run(id);
        return true;
      });
    },
    admit({ device, userId, sessionId, requestId, method, path, operational, remainingNanos }) {
      if (!["android", "iphone"].includes(device) || !uuid(requestId) || !uuid(userId) || !uuid(sessionId) ||
          method !== "POST" || path !== questionsPath || operational !== true ||
          !Number.isSafeInteger(remainingNanos) || remainingNanos < turnNanos) return null;
      return atomically(db, () => {
        const row = windowRow(), now = clock();
        if (row.state !== "armed" || !active(row, now) || pending() ||
            db.prepare("SELECT 1 FROM slot WHERE request_id=?").get(requestId)) return null;
        const eligible = db.prepare(`SELECT position FROM slot WHERE request_id IS NULL AND
          device=? AND user_id=? AND session_id=? ORDER BY position LIMIT 1`).get(device, userId.toLowerCase(), sessionId.toLowerCase());
        if (!eligible) return null;
        db.prepare("UPDATE slot SET request_id=?,admitted_at=?,reserved_nanos=? WHERE position=?")
          .run(requestId, now, turnNanos, eligible.position);
        return { position: eligible.position, requestId, reservedNanos: turnNanos };
      });
    },
    settle({ requestId, responseId, ledgerId, state, chargedNanos }) {
      return atomically(db, () => {
        if (!uuid(requestId) || pending()?.request_id !== requestId || responseId !== requestId ||
            !uuid(ledgerId) || ledgerId.toLowerCase() !== requestId.toLowerCase() ||
            state !== "settled" || !Number.isSafeInteger(chargedNanos) || chargedNanos < 0 || chargedNanos > turnNanos) {
          stop();
          return false;
        }
        db.prepare("UPDATE slot SET charged_nanos=? WHERE request_id=?").run(chargedNanos, requestId);
        return true;
      });
    },
    stop,
    status() {
      return { state: windowRow().state, slots: db.prepare(`SELECT position,request_id AS requestId,
        admitted_at AS admittedAt,reserved_nanos AS reservedNanos,charged_nanos AS chargedNanos FROM slot ORDER BY position`).all() };
    },
    close() { db.close(); },
  };
}

module.exports = { createPhysicalWindow, openPhysicalWindow };
