"use strict";

const { parseDump, tableSignature } = require("./archive-tables.cjs");
const { requireValue } = require("./photo-storage.cjs");
function archiveRows(sh, psql, dump, manifest) {
  const { t } = parseDump(sh, dump);
  const names = Object.keys(manifest.archivedTables);
  requireValue(t.size === names.length, "ARCHIVE_TABLE_COUNT");
  const ident = (s) => {
    requireValue(/^[A-Za-z_][A-Za-z0-9_]*$/.test(s), "RESTORE_IDENTIFIER");
    return '"' + s + '"';
  };
  const tag = "RECOVERY_AUDIT_" + require("node:crypto").randomUUID().replace(/-/g, "") + "_";
  const batch = [];
  for (const [n, row] of t) {
    requireValue(
      manifest.archivedTables[n] === tableSignature(row),
      "INDEPENDENT_ARCHIVE_DATA_SIGNATURE",
    );
    requireValue(!row.rows.some((l) => l.startsWith(tag)), "TABLE_BOUNDARY_COLLISION");
    batch.push(
      "SELECT '" + tag + n + "';",
      "COPY (SELECT " +
        row.cols.map(ident).join(",") +
        " FROM ONLY " +
        n.split(".").map(ident).join(".") +
        ") TO STDOUT;",
    );
  }
  batch.push("SELECT '" + tag + "END';");
  const result = psql(
    "BEGIN READ ONLY; SET LOCAL TIME ZONE 'UTC'; SET LOCAL DateStyle TO 'ISO, MDY'; SET LOCAL search_path TO pg_catalog,public,extensions; SET LOCAL row_security TO off;\n" +
      batch.join("\n") +
      "\nROLLBACK;",
  );
  const data = new Map();
  let cur;
  for (const l of result.split(/\r?\n/)) {
    if (l.startsWith(tag)) {
      cur = l.slice(tag.length);
      if (cur === "END") break;
      requireValue(t.has(cur) && !data.has(cur), "RESTORE_DATASET_BOUNDARY");
      data.set(cur, []);
    } else if (cur) data.get(cur).push(l);
  }
  requireValue(
    names.every(
      (n) =>
        data.has(n) &&
        tableSignature({ cols: t.get(n).cols, rows: data.get(n) }) === manifest.archivedTables[n],
    ),
    "RESTORED_TABLE_ROW_MISMATCH",
  );
  return t.size;
}
module.exports = { archiveRows };
