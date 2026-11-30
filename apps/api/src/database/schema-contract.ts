import type { QueryResultRow } from "pg";

export interface SchemaExecutor {
  query<Row extends QueryResultRow = QueryResultRow>(
    sql: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
  exec(sql: string): Promise<void>;
}

/** Catalog-only, engine-specific comparison; never reads application row contents. */
function catalogQueries(managed:boolean) {
  return {
    tables: `SELECT c.relname AS name, c.relkind, c.relpersistence, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname=ANY($1::pg_catalog.text[]) ORDER BY c.relname`,
    columns: `SELECT c.relname AS table_name, a.attname AS name, a.attnum,
      pg_catalog.format_type(a.atttypid,a.atttypmod) AS type, a.attnotnull, a.attidentity, a.attgenerated,
      pg_catalog.pg_get_expr(d.adbin,d.adrelid) AS default_value,
      ${managed ? `CASE WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(a.attacl) x WHERE x.grantee<>c.relowner)
        THEN NULL ELSE a.attacl::pg_catalog.text END` : 'a.attacl::pg_catalog.text'} AS column_acl
      FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid=a.attrelid
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      WHERE n.nspname='public' AND c.relname=ANY($1::pg_catalog.text[]) AND a.attnum>0 AND NOT a.attisdropped
      ORDER BY c.relname,a.attnum`,
    constraints: `SELECT c.relname AS table_name, k.conname AS name, k.contype, k.convalidated,
      k.condeferrable,k.condeferred,pg_catalog.pg_get_constraintdef(k.oid) AS definition
      FROM pg_catalog.pg_constraint k JOIN pg_catalog.pg_class c ON c.oid=k.conrelid
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname=ANY($1::pg_catalog.text[]) AND k.contype<>'n'
      ORDER BY c.relname,k.conname`,
    indexes: `SELECT c.relname AS table_name,i.relname AS name,x.indisvalid,x.indisready,
      x.indisunique,x.indisprimary,pg_catalog.pg_get_indexdef(i.oid) AS definition
      FROM pg_catalog.pg_index x JOIN pg_catalog.pg_class c ON c.oid=x.indrelid JOIN pg_catalog.pg_class i ON i.oid=x.indexrelid
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname=ANY($1::pg_catalog.text[]) ORDER BY c.relname,i.relname`,
    policies: `SELECT c.relname AS table_name,p.polname,p.polpermissive,p.polcmd,
      p.polroles::pg_catalog.text,pg_catalog.pg_get_expr(p.polqual,p.polrelid) AS using_expression,
      pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid) AS check_expression
      FROM pg_catalog.pg_policy p JOIN pg_catalog.pg_class c ON c.oid=p.polrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname=ANY($1::pg_catalog.text[]) ORDER BY c.relname,p.polname`,
    triggers: `SELECT c.relname AS table_name,t.tgname,t.tgenabled,pg_catalog.pg_get_triggerdef(t.oid) AS definition
      FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname=ANY($1::pg_catalog.text[]) AND NOT t.tgisinternal ORDER BY c.relname,t.tgname`,
    rules: `SELECT c.relname AS table_name,r.rulename,pg_catalog.pg_get_ruledef(r.oid) AS definition
      FROM pg_catalog.pg_rewrite r JOIN pg_catalog.pg_class c ON c.oid=r.ev_class JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname=ANY($1::pg_catalog.text[]) ORDER BY c.relname,r.rulename`,
    grants: `SELECT c.relname AS table_name,
      CASE WHEN a.grantee=c.relowner THEN '<owner>' WHEN a.grantee=0 THEN 'PUBLIC'
      ELSE pg_catalog.pg_get_userbyid(a.grantee) END AS grantee,a.privilege_type,a.is_grantable
      FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
      WHERE n.nspname='public' AND c.relname=ANY($1::pg_catalog.text[])
      ORDER BY c.relname,grantee,a.privilege_type`,
    sequences: `SELECT c.relname AS name,s.seqstart::pg_catalog.text,s.seqincrement::pg_catalog.text,s.seqmax::pg_catalog.text,
      s.seqmin::pg_catalog.text,s.seqcache::pg_catalog.text,s.seqcycle,
      ${managed ? `CASE WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('S',c.relowner))) x
        WHERE x.grantee<>c.relowner) THEN NULL ELSE c.relacl::pg_catalog.text END` : 'c.relacl::pg_catalog.text'} AS acl
      FROM pg_catalog.pg_sequence s JOIN pg_catalog.pg_class c ON c.oid=s.seqrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname IN ('work_request_code_seq','task_code_seq')
      AND 'schema_migrations'=ANY($1::pg_catalog.text[]) ORDER BY c.relname`,
    defaultPrivileges: `SELECT CASE WHEN d.defaclrole=(SELECT oid FROM pg_catalog.pg_roles WHERE rolname=current_user)
      THEN '<owner>' ELSE pg_catalog.pg_get_userbyid(d.defaclrole) END AS owner,
      COALESCE(n.nspname,'') AS schema,d.defaclobjtype,
      CASE WHEN a.grantee=d.defaclrole THEN '<owner>' WHEN a.grantee=0 THEN 'PUBLIC'
      ELSE pg_catalog.pg_get_userbyid(a.grantee) END AS grantee,a.privilege_type,a.is_grantable
      FROM pg_catalog.pg_default_acl d LEFT JOIN pg_catalog.pg_namespace n ON n.oid=d.defaclnamespace
      LEFT JOIN LATERAL pg_catalog.aclexplode(d.defaclacl) a ON true
      WHERE 'schema_migrations'=ANY($1::pg_catalog.text[])
      ${managed ? `AND d.defaclrole=(SELECT oid FROM pg_catalog.pg_roles WHERE rolname=current_user)
        AND (d.defaclnamespace=0 OR n.nspname='public')` : ''}
      ORDER BY owner,schema,d.defaclobjtype,grantee,a.privilege_type`,
  };
}

export async function readSchemaContract(db: SchemaExecutor, tables: readonly string[], managed = false) {
  const queries=catalogQueries(managed);
  const contract: Record<string, QueryResultRow[]> = {};
  for (const [name, sql] of Object.entries(queries))
    contract[name] = (await db.query(sql, [tables])).rows;
  return contract;
}

/** Compare the canonical catalog locally in PostgreSQL and transfer a single digest. */
export async function readSchemaContractDigest(db:SchemaExecutor,tables:readonly string[]) {
  const fields=Object.entries(catalogQueries(false)).map(([name,query])=>
    "'"+name+"', (SELECT coalesce(jsonb_agg(to_jsonb(row) ORDER BY to_jsonb(row)::text COLLATE \"C\"),'[]'::jsonb) FROM ("+query+") row)");
  const sql="SELECT encode(sha256(convert_to(jsonb_build_object("+fields.join(",")+")::text,'UTF8')),'hex') AS fingerprint";
  return (await db.query<{fingerprint:string}>(sql,[tables])).rows[0]?.fingerprint;
}
