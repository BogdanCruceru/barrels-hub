# Restaurarea proprietarilor extensiilor Commercial pe PostgreSQL 17.6

Procedură locală verificată pentru imaginea `supabase/postgres@sha256:d5424e9f4d0c21d63991c3f3dd77881f23f722c3a212452a61bc91924b79e8c8` și inventarul LEGACY v21 din acest checkpoint. Pentru alt snapshot se citesc întâi proprietarii, versiunile și schemele din manifestul său.

La 29 noiembrie 2026, restaurările izolate ale fixture-ului v22 și ale checkpointului Commercial anterior activării fotografiilor au reprodus același profil de cinci extensii. Executorul verifică și granturile bazei create sub un nume local. [Procedura v22 pentru PostgreSQL și Storage](../tools/recovery-v22/README.md)

1. Verifică arhiva independentă, extracția autentificată și manifestul. Creează o bază nouă din `template0`, cu proprietar `postgres`, în instanța de restaurare fără rețea. Păstrează baza primei probe.
2. Pornește o singură conexiune locală de inițializare ca `supabase_admin` cu `PGOPTIONS=-c session_preload_libraries=`. Opțiunea este limitată la acea conexiune. Încărcătorul Supabase `supautils` atribuia toate cele trei extensii rolului privilegiat chiar după `SET ROLE postgres`. În conexiunea nativă, PostgreSQL permite rolului `postgres` să creeze cele două extensii marcate `trusted`.
3. Rulează tranzacția de mai jos exclusiv în baza nouă. Pentru extensia care cere superutilizator, rolul temporar NOLOGIN există într-o singură tranzacție. Funcțiile și vederile păstrează proprietarii observați în prima restaurare. Înainte de `REASSIGN OWNED` PostgreSQL trebuie să găsească un singur obiect deținut de rolul temporar, chiar extensia `pg_stat_statements` din această bază. Tranzacția elimină rolul înainte de commit.
4. Verifică toate cele cinci extensii după nume, versiune, schemă și proprietar. Din lista produsă de `pg_restore --list` selectează cu `--use-list` toate intrările, mai puțin cele două instrucțiuni de creare a schemelor `extensions` și `vault` deja executate cu proprietarii lor originali. Păstrează intrările pentru extensii, comentarii, granturi, obiecte și date. În această arhivă rezultă 829 din 831 de intrări. Arhiva rămâne identică.
5. Aplică o singură dată `pg_restore --single-transaction --exit-on-error` prin loopback. Compară starea rezultată cu toate datele și metadatele înregistrate în snapshot. Pentru acest run, protecția scriitorilor live s-a întrerupt după snapshot și Work a blocat migrarea.

```sql
BEGIN;
SET LOCAL search_path TO pg_catalog;
CREATE SCHEMA extensions AUTHORIZATION postgres;
CREATE SCHEMA vault AUTHORIZATION supabase_admin;
DO $native$ BEGIN IF current_setting('session_preload_libraries') <> '' THEN RAISE EXCEPTION 'NATIVE_BOOTSTRAP_CONNECTION_REQUIRED'; END IF; END $native$;
SET LOCAL ROLE postgres;
CREATE EXTENSION pgcrypto WITH SCHEMA extensions VERSION '1.3';
CREATE EXTENSION "uuid-ossp" WITH SCHEMA extensions VERSION '1.1';
RESET ROLE;
CREATE ROLE rt_restore_pgstat_20261129 NOLOGIN SUPERUSER;
SET LOCAL ROLE rt_restore_pgstat_20261129;
CREATE EXTENSION pg_stat_statements WITH SCHEMA extensions VERSION '1.11';
RESET ROLE;
ALTER FUNCTION extensions.pg_stat_statements_info() OWNER TO supabase_admin;
ALTER FUNCTION extensions.pg_stat_statements(boolean) OWNER TO supabase_admin;
ALTER FUNCTION extensions.pg_stat_statements_reset(oid,oid,bigint,boolean) OWNER TO supabase_admin;
ALTER VIEW extensions.pg_stat_statements OWNER TO supabase_admin;
ALTER VIEW extensions.pg_stat_statements_info OWNER TO supabase_admin;
DO $owner_scope$
DECLARE stage_oid oid := 'rt_restore_pgstat_20261129'::regrole;
BEGIN
 IF (SELECT count(*) FROM pg_shdepend s WHERE s.refclassid='pg_authid'::regclass AND s.refobjid=stage_oid AND s.deptype='o') <> 1
 OR NOT EXISTS (
 SELECT FROM pg_shdepend s JOIN pg_extension e ON s.classid='pg_extension'::regclass AND s.objid=e.oid
 WHERE s.refclassid='pg_authid'::regclass AND s.refobjid=stage_oid AND s.deptype='o'
 AND e.extname='pg_stat_statements' AND s.dbid=(SELECT oid FROM pg_database WHERE datname=current_database())
 ) THEN RAISE EXCEPTION 'STAGING_ROLE_OWNERSHIP_SCOPE'; END IF;
END
$owner_scope$;
REASSIGN OWNED BY rt_restore_pgstat_20261129 TO postgres;
DROP ROLE rt_restore_pgstat_20261129;
CREATE EXTENSION supabase_vault WITH SCHEMA vault VERSION '0.3.1';
DO $check$
BEGIN
 IF (SELECT count(*) FROM pg_extension) <> 5 OR EXISTS (
   SELECT v.name,v.version,v.schema_name,v.owner_name
   FROM (VALUES ('pg_stat_statements','1.11','extensions','postgres'),
     ('pgcrypto','1.3','extensions','postgres'), ('uuid-ossp','1.1','extensions','postgres'),
     ('plpgsql','1.0','pg_catalog','supabase_admin'), ('supabase_vault','0.3.1','vault','supabase_admin'))
       AS v(name,version,schema_name,owner_name)
   EXCEPT SELECT e.extname::text,e.extversion,n.nspname::text,pg_get_userbyid(e.extowner)::text
     FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace
 ) THEN RAISE EXCEPTION 'EXTENSION_OWNER_PRECHECK_FAILED'; END IF;
END
$check$;
COMMIT;
```

Comenzile PostgreSQL folosite sunt documentate în [CREATE EXTENSION](https://www.postgresql.org/docs/17/sql-createextension.html), [REASSIGN OWNED](https://www.postgresql.org/docs/17/sql-reassign-owned.html) și [pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html).
