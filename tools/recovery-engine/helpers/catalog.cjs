"use strict";
function check(value, message) {
  if (!value) throw new Error(message);
}
const tablelist =
  "SELECT n.nspname AS schema,c.relname AS name,c.oid::text,pg_get_userbyid(c.relowner) AS owner,c.relrowsecurity AS rls,c.relforcerowsecurity AS force_rls,coalesce((SELECT jsonb_agg(jsonb_build_array(pg_get_userbyid(a.grantor),CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,a.privilege_type,a.is_grantable) ORDER BY pg_get_userbyid(a.grantor),CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,a.privilege_type) FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a),'[]'::jsonb) AS acl FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind='r' AND c.relpersistence<>'t' AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_(toast|temp)' AND (NOT EXISTS (SELECT FROM pg_depend d WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.deptype='e') OR EXISTS (SELECT FROM pg_extension e WHERE c.oid=ANY(e.extconfig))) ORDER BY n.nspname COLLATE \"C\",c.relname COLLATE \"C\"";
const seqList =
  "SELECT n.nspname AS schema,c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind='S' AND n.nspname NOT IN('pg_catalog','information_schema') AND n.nspname !~ '^pg_(toast|temp)' AND NOT EXISTS(SELECT FROM pg_depend d WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.deptype='e') ORDER BY 1,2";
const roleList =
  'SELECT rolname::text AS name,rolsuper AS superuser,rolinherit AS inherit,rolcreaterole AS createrole,rolcreatedb AS createdb,rolcanlogin AS login,rolreplication AS replication,rolbypassrls AS bypassrls,rolconnlimit AS connections,rolvaliduntil::text AS valid_until FROM pg_roles ORDER BY rolname COLLATE "C"';
const members =
  "SELECT p.rolname::text AS parent,m.rolname::text AS member,gr.rolname::text AS grantor,a.admin_option AS admin,a.inherit_option AS inherit,a.set_option AS can_set FROM pg_auth_members a JOIN pg_roles p ON p.oid=a.roleid JOIN pg_roles m ON m.oid=a.member JOIN pg_roles gr ON gr.oid=a.grantor ORDER BY 1,2,3";
const extList =
  'SELECT e.extname::text AS name,e.extversion AS version,n.nspname::text AS schema,pg_get_userbyid(e.extowner) AS owner FROM pg_extension e JOIN pg_namespace n ON e.extnamespace=n.oid ORDER BY e.extname COLLATE "C"';
const policies =
  'SELECT schemaname::text AS schema,tablename::text AS name,policyname::text AS policy,permissive,roles::text[] AS roles,cmd,qual,with_check FROM pg_policies WHERE schemaname NOT IN(\'pg_catalog\',\'information_schema\') ORDER BY schemaname COLLATE "C",tablename COLLATE "C",policyname COLLATE "C"';
const name = (r) => {
  check(
    /^[A-Za-z_][A-Za-z0-9_]*$/.test(r.schema) && /^[A-Za-z_][A-Za-z0-9_]*$/.test(r.name),
    "UNEXPECTED_DATASET_NAME",
  );
  return '"' + r.schema + '"."' + r.name + '"';
};
function rowSQL(relations) {
  check(relations.length > 0, "NO_DATASET_TABLES");
  return (
    relations
      .map(
        (t) =>
          "SELECT '" +
          t.schema +
          "." +
          t.name +
          "'::text AS dataset,count(*)::int AS rows,encode(sha256(convert_to(coalesce(string_agg(h,'' ORDER BY h COLLATE \"C\"),''),'UTF8')),'hex') AS sha256 FROM (SELECT encode(sha256(convert_to(to_jsonb(v)::text,'UTF8')),'hex') AS h FROM ONLY " +
          name(t) +
          " v) q",
      )
      .join("\nUNION ALL\n") + " ORDER BY 1"
  );
}
function seqSQL(list) {
  return (
    list
      .map(
        (t) =>
          "SELECT '" +
          t.schema +
          "." +
          t.name +
          "'::text AS sequence,last_value::text AS value,is_called FROM " +
          name(t),
      )
      .join(" UNION ALL ") + " ORDER BY 1"
  );
}
const grantsSql =
  "SELECT pg_get_userbyid(d.datdba) AS owner,pg_get_userbyid(a.grantor) AS grantor,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,a.privilege_type AS privilege,a.is_grantable AS grantable FROM pg_database d CROSS JOIN LATERAL aclexplode(coalesce(d.datacl,acldefault('d',d.datdba))) a WHERE d.datname=current_database() ORDER BY 1,2,3,4,5";
module.exports = {
  tablelist,
  seqList,
  roleList,
  members,
  extList,
  policies,
  rowSQL,
  seqSQL,
  grantsSql,
};
