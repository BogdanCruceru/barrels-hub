"use strict";

const { requireValue } = require("./photo-storage.cjs");
const { canonical } = require("./checkpoint.cjs");
const { grantsSql } = require("./catalog.cjs");
// pg_restore without --create intentionally uses a new local database name. Its database-level
// grants must be restored separately. The resource guard is checked inside the SQL transaction.
function restoreDatabaseAccess(sql, target, desired) {
  requireValue(/^photo_(synthetic|before|after)$/.test(target), "DISPOSABLE_DATABASE_NAME");
  const read = () =>
    JSON.parse(sql("SELECT coalesce(json_agg(g),'[]'::json) FROM (" + grantsSql + ") g"));
  const current = read();
  function id(row) {
    requireValue(
      row.owner === "postgres" &&
        row.grantor === "postgres" &&
        /^(PUBLIC|[a-z_][a-z0-9_]*)$/.test(row.grantee) &&
        ["CREATE", "CONNECT", "TEMPORARY"].includes(row.privilege) &&
        typeof row.grantable === "boolean",
      "UNSUPPORTED_DATABASE_ACL",
    );
    return row.grantee + ":" + row.privilege;
  }
  const before = new Map(current.map((r) => [id(r), r])),
    after = new Map(desired.map((r) => [id(r), r]));
  requireValue(
    before.size === current.length && after.size === desired.length,
    "AMBIGUOUS_DATABASE_ACL",
  );
  const command = (direction, row) => {
    const recipient = row.grantee === "PUBLIC" ? "PUBLIC" : '"' + row.grantee + '"';
    return (
      direction +
      " " +
      row.privilege +
      ' ON DATABASE "' +
      target +
      '" ' +
      (direction === "GRANT" ? "TO " : "FROM ") +
      recipient +
      (direction === "GRANT" && row.grantable ? " WITH GRANT OPTION" : "") +
      ";"
    );
  };
  const changes = [];
  for (const [key, row] of before) {
    const want = after.get(key);
    if (!want) changes.push(command("REVOKE", row));
    else if (row.grantable && !want.grantable)
      changes.push(command("REVOKE GRANT OPTION FOR", row));
  }
  for (const [key, row] of after) {
    const old = before.get(key);
    if (!old || (!old.grantable && row.grantable)) changes.push(command("GRANT", row));
  }
  if (changes.length) {
    const guard =
      "DO $guard$ BEGIN IF current_database() <> '" +
      target +
      "' OR current_setting('bh_recovery.isolated',true) IS DISTINCT FROM 'on' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR current_setting('cron.launch_active_jobs',true) IS DISTINCT FROM 'off' THEN RAISE EXCEPTION 'ISOLATED_DATABASE_REQUIRED'; END IF; END $guard$;";
    sql(["BEGIN;", guard, "SET LOCAL ROLE postgres;", ...changes, "COMMIT;"].join("\n"));
  }
  requireValue(canonical(read()) === canonical(desired), "RESTORED_DATABASE_ACL");
  return changes.length;
}
module.exports = { restoreDatabaseAccess };
