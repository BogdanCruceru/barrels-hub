"use strict";

const fs = require("node:fs");
const path = require("node:path");
const C = require("./catalog.cjs");
const { storageSql, storageSqlLegacyV24, planStorage, planStorageLegacyV24, requireValue } = require("./photo-storage.cjs");
const stable = (value) =>
  Array.isArray(value)
    ? value.map(stable)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((k) => [k, stable(value[k])]),
        )
      : value;
const canonical = (value) => JSON.stringify(stable(value));
const identifiers = (name) => {
  requireValue(/^[A-Za-z_][A-Za-z_0-9]*$/.test(name), "UNSUPPORTED_IDENTIFIER");
  return '"' + name + '"';
};
async function foreignKeys(rows) {
  const keys = await rows(
    "SELECT ns.nspname AS s,c.relname AS t,nt.nspname AS ts,ct.relname AS tt,k.confmatchtype AS match,ARRAY(SELECT attname::text FROM unnest(k.conkey) WITH ORDINALITY x(i,j) JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=x.i ORDER BY j) AS cols,ARRAY(SELECT attname::text FROM unnest(k.confkey) WITH ORDINALITY x(i,j) JOIN pg_attribute a ON a.attrelid=k.confrelid AND a.attnum=x.i ORDER BY j) AS ref FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace JOIN pg_class ct ON ct.oid=k.confrelid JOIN pg_namespace nt ON nt.oid=ct.relnamespace WHERE k.contype='f' AND ns.nspname NOT IN('pg_catalog','information_schema') ORDER BY ns.nspname,c.relname,k.conname",
  );
  const parts = keys.map((k) => {
    const a = k.cols.map((c) => "a." + identifiers(c)),
      b = k.ref.map((c) => "b." + identifiers(c));
    const nonnull = a.map((c) => c + " IS NOT NULL").join(" AND "),
      allnull = a.map((c) => c + " IS NULL").join(" AND ");
    const join = a.map((v, i) => v + "=" + b[i]).join(" AND "),
      partial = k.match === "f" ? " OR (NOT (" + nonnull + ") AND NOT (" + allnull + "))" : "";
    return (
      "SELECT count(*) AS n FROM " +
      identifiers(k.s) +
      "." +
      identifiers(k.t) +
      " a WHERE ((" +
      nonnull +
      ") AND NOT EXISTS (SELECT FROM " +
      identifiers(k.ts) +
      "." +
      identifiers(k.tt) +
      " b WHERE " +
      join +
      "))" +
      partial
    );
  });
  const [r] = await rows(
    "SELECT coalesce(sum(n),0)::int AS orphans FROM (" + parts.join(" UNION ALL ") + ") counted",
  );
  requireValue(r.orphans === 0, "FOREIGN_KEY_ORPHANS");
  return keys.length;
}
async function snapshot(client, verifyV23) {
  return snapshotForProfile(client, verifyV23, null);
}
async function snapshotLegacyV24(client, { verifyV23, verifyV24 }) {
  requireValue(typeof verifyV23 === "function" && typeof verifyV24 === "function", "V24_VERIFIERS_REQUIRED");
  return snapshotForProfile(client, verifyV23, verifyV24);
}
async function snapshotForProfile(client, verifyV23, verifyV24) {
  const legacyV24 = verifyV24 !== null;
  const rows = async (q, args) => (await client.query(q, args)).rows;
  const [tx] = await rows(
    "SELECT current_setting('transaction_isolation') AS isolation,current_setting('transaction_read_only') AS ro,current_setting('server_version_num') AS version",
  );
  requireValue(
    tx.ro === "on" && tx.isolation === "repeatable read" && tx.version === "170006",
    "SNAPSHOT_TRANSACTION",
  );
  await client.query(
    "SET LOCAL TIME ZONE 'UTC'; SET LOCAL DateStyle TO 'ISO, MDY'; SET LOCAL search_path TO pg_catalog,public,extensions; SET LOCAL row_security TO off",
  );
  await verifyV23({ query: (q, v) => client.query(q, v) }, true);
  const ledger = (await rows("SELECT version FROM public.schema_migrations ORDER BY version")).map(
    (r) => r.version,
  );
  const origins = await rows("SELECT origin FROM public.schema_initialization");
  const [origin] = origins;
  if (legacyV24) {
    requireValue(origins.length === 1 && origin?.origin === "LEGACY" &&
      ledger.length === 24 && ledger.every((v, i) => v === i + 1), "V24_LEDGER");
    await verifyV24({ query: (q, v) => client.query(q, v) });
  } else {
    requireValue(
      (ledger.length === 23 && ledger.every((v, i) => v === i + 1) && origin?.origin === "LEGACY") ||
        (ledger.length===7 && ledger.every((v,i)=>v===i+17) && origin?.origin==="CLEAN_BASELINE"),
      "V23_LEDGER",
    );
  }
  const relations = (await rows(C.tablelist)).map(({ oid, ...r }) => ({
    ...r,
    acl: r.acl.sort((a, b) => canonical(a).localeCompare(canonical(b))),
  }));
  const app = relations.filter((r) => r.schema === "public");
  requireValue(app.length === 28 && app.every((r) => r.rls), "APPLICATION_SCHEMA_OR_RLS");
  const datasets = await rows(C.rowSQL(relations)),
    seq = await rows(C.seqList),
    sequences = seq.length ? await rows(C.seqSQL(seq)) : [];
  const structure = await rows(fs.readFileSync(path.join(__dirname, "structure.sql"), "utf8"));
  const tables = Object.fromEntries(datasets.map((r) => [r.dataset, r.rows]));
  requireValue(tables["vault.secrets"] === 0, "VAULT_KEY_CUSTODY_REVIEW");
  const roles = await rows(C.roleList);
  const memberships = await rows(C.members),
    extensions = await rows(C.extList),
    policies = (await rows(C.policies)).map((p) => ({ ...p, roles: p.roles.sort() }));
  const databaseAccess = await rows(C.grantsSql);
  const storage = {};
  for (const [k, q] of Object.entries(legacyV24 ? storageSqlLegacyV24 : storageSql)) storage[k] = await rows(q);
  const objects = legacyV24 ? planStorageLegacyV24(storage) : planStorage(storage),
    fkCount = await foreignKeys(rows);
  const [marker] = await rows(
    "SELECT count(*)::int AS cutover FROM public.outbox_events WHERE deduplication_key='push.cutover.v1' AND event_type='push.cutover'",
  );
  requireValue(marker.cutover === 1, "PUSH_CUTOVER_MARKER");
  return {
    version: legacyV24 ? 24 : 23,
    origin: origin.origin,
    ledger,
    relations,
    datasets,
    sequences,
    structure,
    roles,
    memberships,
    extensions,
    policies,
    databaseAccess,
    storage,
    objects,
    fkCount,
    cutover: marker.cutover,
  };
}
function compare(expected, actual) {
  const different = [];
  for (const k of new Set([...Object.keys(expected), ...Object.keys(actual)]))
    if (canonical(expected[k]) !== canonical(actual[k])) different.push(k);
  if (different.length) throw Error("PARITY_" + different.join("_"));
  return {
    datasets: actual.datasets.length,
    tables: actual.relations.length,
    applicationTables: 28,
    sequences: actual.sequences.length,
    roles: actual.roles.length,
    memberships: actual.memberships.length,
    extensionOwners: actual.extensions.length,
    foreignKeys: actual.fkCount,
    structureCategories: actual.structure.length,
    objects: actual.objects.length,
  };
}
module.exports = { snapshot, snapshotLegacyV24, compare, canonical };
