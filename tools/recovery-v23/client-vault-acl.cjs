"use strict";

const { tablelist } = require("./catalog.cjs");
const { canonical } = require("./checkpoint.cjs");
const known = { postgres: new Set(["DELETE", "REFERENCES", "SELECT", "TRUNCATE"]), service_role: new Set(["DELETE", "SELECT"]) };

async function readVault(client) {
  const rel = (await client.query(tablelist)).rows.find(x => x.schema === "vault" && x.name === "secrets");
  if (!rel || rel.owner !== "supabase_admin" || rel.rls || rel.force_rls) throw Error("VAULT_RELATION_PROFILE");
  return rel.acl;
}
async function reconcileIsolatedVault(client, database, expected) {
  if (!Array.isArray(expected) || !expected.length) throw Error("SOURCE_VAULT_RECEIPT_REQUIRED");
  await client.query("BEGIN");
  try {
    const id=(await client.query("SELECT current_database() db, current_user actor, current_setting('bh_recovery.isolated', true) isolated, inet_server_addr()::text ip")).rows[0];
    if (id.db !== database || !/^photo_(before|after|synthetic)$/.test(database) || id.actor !== "supabase_admin" || id.isolated !== "on" || !["127.0.0.1","127.0.0.1/32"].includes(id.ip)) throw Error("VAULT_TARGET_MUST_BE_ISOLATED");
    const have=await readVault(client), key=x=>canonical(x);
    if (expected.some(x=>!have.some(y=>key(x)===key(y)))) throw Error("VAULT_PRIVILEGE_MISSING");
    const excess=have.filter(x=>!expected.some(y=>key(x)===key(y)));
    for (const [grantor, grantee, priv, grantable] of excess) {
      if (grantor !== "supabase_admin" || !known[grantee]?.has(priv) || grantable !== (grantee === "postgres")) throw Error("VAULT_UNRECOGNIZED_EXTRA_GRANT");
      await client.query("REVOKE "+priv+' ON TABLE vault.secrets FROM "'+grantee+'" RESTRICT');
    }
    const after=(await readVault(client)).map(key).sort();
    if (canonical(after)!==canonical(expected.map(key).sort())) throw Error("VAULT_RESTORED_ACL_MISMATCH");
    await client.query("COMMIT");
    return excess.length;
  } catch(e) {await client.query("ROLLBACK");throw e;}
}
module.exports={readVault,reconcileIsolatedVault};
