"use strict";

const { hash, requireValue } = require("./photo-storage.cjs");
function parseDump(data, toc) {
  const tables = new Map();
  let current;
  for (const line of data.split(/\r?\n/)) {
    if (current) {
      if (line === "\\.") {
        current = null;
      } else current.rows.push(line);
      continue;
    }
    const match = /^COPY ([a-z][a-z0-9_]*)\.([a-z][a-z0-9_]*) \(([^)]+)\) FROM stdin;$/.exec(line);
    if (match) {
      const name = match[1] + "." + match[2];
      requireValue(!tables.has(name), "DUPLICATE_COPY");
      current = { cols: match[3].split(", ").map((s) => s.replace(/^"|"$/g, "")), rows: [] };
      tables.set(name, current);
    }
  }
  requireValue(
    !current &&
      tables.size >= 28 &&
      tables.size === toc.split(/\r?\n/).filter((l) => /^\d+;.* TABLE DATA /.test(l)).length,
    "ARCHIVE_TABLE_COVERAGE",
  );
  return { t: tables, toc };
}
const tableSignature = (table) =>
  hash(table.cols.join("\t") + "\n" + [...table.rows].sort().join("\n"));
module.exports = { parseDump, tableSignature };
