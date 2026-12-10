"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { snapshot, snapshotLegacyV24 } = require("./checkpoint.cjs");

const versions = (length, first = 1) => Array.from({ length }, (_, index) => index + first);
const catalogReached = new Error("CATALOG_PHASE_REACHED");

function client(ledger, origin = "LEGACY", version = "170006") {
  return {
    async query(sql) {
      if (sql.startsWith("SELECT current_setting(")) {
        return { rows: [{ isolation: "repeatable read", ro: "on", version }] };
      }
      if (sql.startsWith("SET LOCAL ")) return { rows: [] };
      if (sql.includes("FROM public.schema_migrations")) {
        return { rows: ledger.map((version) => ({ version })) };
      }
      if (sql.includes("FROM public.schema_initialization")) {
        return { rows: [{ origin }] };
      }
      throw catalogReached;
    },
  };
}

test("LEGACY v24 requires the exact ledger and both schema verifiers", async () => {
  const calls = [];
  const verifiers = {
    verifyV23: async (_database, postgres) => {
      assert.equal(postgres, true);
      calls.push(23);
    },
    verifyV24: async () => calls.push(24),
  };
  await assert.rejects(snapshotLegacyV24(client(versions(24)), verifiers), catalogReached);
  assert.deepEqual(calls, [23, 24]);

  await assert.rejects(snapshotLegacyV24(client(versions(23)), verifiers), /V24_LEDGER/);
  await assert.rejects(snapshotLegacyV24(client([...versions(23), 25]), verifiers), /V24_LEDGER/);
  await assert.rejects(snapshotLegacyV24(client(versions(24), "CLEAN_BASELINE"), verifiers), /V24_LEDGER/);
  await assert.rejects(snapshotLegacyV24(client(versions(24)), { verifyV23: verifiers.verifyV23 }), /V24_VERIFIERS_REQUIRED/);
  await assert.rejects(snapshotLegacyV24(client(versions(24), "LEGACY", "170007"), verifiers), /SNAPSHOT_TRANSACTION/);
});

test("v23 retains its LEGACY and historical CLEAN_BASELINE profiles", async () => {
  const verify = async () => {};
  await assert.rejects(snapshot(client(versions(23)), verify), catalogReached);
  await assert.rejects(snapshot(client(versions(7, 17), "CLEAN_BASELINE"), verify), catalogReached);
  await assert.rejects(snapshot(client(versions(24)), verify), /V23_LEDGER/);
});
