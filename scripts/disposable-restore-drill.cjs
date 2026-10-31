#!/usr/bin/env node
/* Synthetic-only restore proof. No target URL, dump path or live credentials accepted. */
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { randomUUID, createHash } = require('node:crypto');
const { mkdtempSync, readFileSync, statSync, realpathSync, rmdirSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { join, resolve } = path;
const { createRequire } = require('node:module');

function localDockerEndpoint(endpoint, platform = process.platform, socketStat = statSync, socketRealpath = realpathSync) {
  if (typeof endpoint !== 'string' || /[\s\x00-\x1f\x7f%?#]/.test(endpoint)) throw new Error('Invalid Docker endpoint');
  if (endpoint.startsWith('npipe:') && platform === 'win32') {
    // URI path encodes a UNC pipe. Parse server/share/name, never just the scheme.
    const address = endpoint.slice('npipe:'.length).replaceAll('\\', '/');
    const prefix = address.startsWith('////') ? '////' : '//';
    const parts = address.slice(prefix.length).split('/');
    if (!address.startsWith(prefix) || parts.length !== 3 || parts[0] !== '.' ||
        parts[1].toLowerCase() !== 'pipe' || !/^[A-Za-z0-9_-]+$/.test(parts[2])) {
      throw new Error('Docker named-pipe server must be explicitly local');
    }
    return `npipe:////./pipe/${parts[2]}`;
  }
  if (endpoint.startsWith('unix:///') && platform !== 'win32') {
    const socket = endpoint.slice('unix://'.length);
    if (socket.startsWith('//') || socket.includes('\\') || !socketStat(socketRealpath(socket)).isSocket()) {
      throw new Error('Docker Unix endpoint must be a local filesystem socket');
    }
    return `unix://${socketRealpath(socket)}`;
  }
  throw new Error('Only a verified local Docker pipe/socket is permitted');
}

function sanitize(message, environment = process.env) {
  let result = String(message);
  for (const [key, value] of Object.entries(environment)) {
    if (value && /password|secret|token|credential|private.?key|api.?key|database_url/i.test(key)) {
      result = result.split(value).join('[REDACTED]');
    }
  }
  return result.replace(/-----BEGIN [\s\S]*?-----END [^-]+-----/g, '[REDACTED KEY]')
    .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi, '[REDACTED URL]')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED JWT]')
    .replace(/((?:password|passwd|pwd|secret|token|api[_-]?key)\s*[=:]\s*)(?:"[^"]*"|'[^']*'|\S+)/gi, '$1[REDACTED]')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').slice(0, 2000);
}

// Do not echo arbitrary subprocess text: tools can print SQL, args or environment.
// Preserve useful, allowlisted diagnostic categories without their sensitive suffixes.
function outputDiagnostic(output) {
  const text = String(output || '');
  const categories = ['permission denied', 'access is denied', 'connection refused', 'no such file',
    'does not exist', 'already exists', 'authentication failed', 'could not connect',
    'could not open', 'error loading config file', 'timeout', 'timed out', 'no space left',
    'constraint', 'syntax error', 'pg_dump: error', 'pg_restore: error', 'psql: error',
    'connection to server', 'no response', 'rejecting connections',
    'the database system is starting up', 'the database system is shutting down',
    'the database system is in recovery mode', 'server closed the connection unexpectedly',
    'terminating connection due to administrator command', 'could not receive data from server',
    'connection reset by peer'];
  const severities = ['FATAL', 'PANIC', 'ERROR', 'WARNING'].filter((value) => text.includes(`${value}:`));
  return { present: Boolean(text), severities, categories: categories.filter((value) => text.toLowerCase().includes(value)),
    rawOutput: text ? 'SUPPRESSED' : 'EMPTY' };
}
function dockerCommand(args, environment, stage, action, execute = spawnSync, timeoutMs = 120_000) {
  try {
    // Capture stderr on success too: unreadable Docker config can silently select default.
    const output = execute('docker', args, { env: environment, encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'], timeout: timeoutMs });
    if (output.error || output.status !== 0 || (action.startsWith('context ') && output.stderr?.trim())) {
      throw { ...output, code: output.error?.code };
    }
    return output.stdout.trim();
  } catch (failure) {
    const error = new Error(`Docker ${action} failed during ${stage}`);
    error.diagnostic = { stage, executable: 'docker', action, exit: failure.status ?? null,
      signal: failure.signal ?? null, code: failure.code ?? null,
      stdout: outputDiagnostic(failure.stdout), stderr: outputDiagnostic(failure.stderr) };
    throw error; // Raw child-process errors may include arguments; deliberately do not expose them.
  }
}
function createLocalDocker(environment = process.env, execute = spawnSync, platform = process.platform) {
  const snapshot = { ...environment };
  const setting = (name) => Object.entries(snapshot).find(([key]) => key.toUpperCase() === name)?.[1];
  if (setting('DOCKER_HOST')) throw new Error('DOCKER_HOST override prohibited; use a verified local Docker context');
  const context = setting('DOCKER_CONTEXT') || dockerCommand(['context', 'show'], snapshot, 'preflight', 'context show', execute);
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(context)) throw new Error('Invalid Docker context name');
  const endpoint = localDockerEndpoint(JSON.parse(dockerCommand(
    ['context', 'inspect', context, '--format', '{{json .Endpoints.docker.Host}}'], snapshot, 'preflight', 'context inspect', execute)), platform);
  // Pin host for ALL engine calls, including cleanup. Ignore later context/env changes.
  for (const key of Object.keys(snapshot)) {
    if (['DOCKER_HOST','DOCKER_CONTEXT','DOCKER_TLS_VERIFY','DOCKER_CERT_PATH','DOCKER_TLS'].includes(key.toUpperCase())) delete snapshot[key];
  }
  const runWithin = (stage, timeoutMs, ...args) => {
    assert.ok(['image','run','inspect','exec','cp','stop','rm','ps'].includes(args[0]), 'Unexpected Docker action');
    assert.ok(Number.isFinite(timeoutMs) && timeoutMs > 0 && timeoutMs <= 120_000, 'Invalid Docker timeout');
    const action = args[0] === 'exec' ? `exec ${args[2]}` : args[0];
    return dockerCommand(['--host', endpoint, ...args], snapshot, stage, action, execute, timeoutMs);
  };
  return { endpoint, run: (stage, ...args) => runWithin(stage, 120_000, ...args), runWithin };
}

function assertOutsideRepository(repository, candidate, paths = path) {
  const windows = paths === path.win32 || (paths === path && process.platform === 'win32');
  const canonical = (value) => windows ? paths.resolve(value).toLowerCase() : paths.resolve(value);
  const relative = paths.relative(canonical(repository), canonical(candidate));
  assert.ok(relative && (paths.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${paths.sep}`)),
    'Temporary dump directory must be outside the repository');
}
function createOwnedTemp(repository, parent = tmpdir()) {
  const root = realpathSync(repository);
  const realParent = realpathSync(parent);
  assertOutsideRepository(root, realParent); // Fail before even creating an empty child.
  const created = mkdtempSync(join(realParent, 'barrels-s3-drill-'));
  try {
    const canonical = realpathSync(created);
    assertOutsideRepository(root, canonical);
    assert.equal(path.dirname(canonical), realParent);
    const identity = statSync(canonical);
    const validate = () => {
      assert.equal(realpathSync(created), canonical, 'Owned temp path changed');
      assertOutsideRepository(realpathSync(repository), realpathSync(created));
      const current = statSync(created);
      assert.equal(current.dev, identity.dev);
      assert.equal(current.ino, identity.ino);
    };
    return { path: canonical, validate, remove: () => { validate(); rmSync(canonical, {recursive:true,force:false}); } };
  } catch (error) {
    // Only remove this empty mkdtemp result, never its parent or recursively on failure.
    try { rmdirSync(created); } catch (cleanup) { throw new AggregateError([error, cleanup], 'Temp validation and cleanup failed', {cause:error}); }
    throw error;
  }
}
async function withCleanup(operation, cleanup) {
  let primary;
  let failed = false;
  let result;
  try { result = await operation(); } catch (error) { primary = error; failed = true; }
  let cleanupErrors;
  try { cleanupErrors = await cleanup(); } catch (error) { cleanupErrors = [error]; }
  if (cleanupErrors.length) {
    throw new AggregateError(failed ? [primary, ...cleanupErrors] : cleanupErrors,
      failed ? 'Primary operation failed AND cleanup failed' : 'Cleanup failed', failed ? {cause:primary} : undefined);
  }
  if (failed) throw primary;
  return result;
}
function errorReport(error) {
  return { message: sanitize(error instanceof Error ? error.message : error),
    ...(error?.diagnostic ? { diagnostic: error.diagnostic } : {}),
    ...(error instanceof AggregateError ? { failures: error.errors.map(errorReport) }
      : error?.cause ? { cause: errorReport(error.cause) } : {}) };
}
const repository = realpathSync(resolve(__dirname, '..'));
const runId = randomUUID().replaceAll('-', '');
const label = `barrels.restore-drill=${runId}`;
const owned = [];
const pools = [];
let database;
let directory;
let localDocker;
let stage = 'preflight';
const image = 'postgres:17-alpine';
function docker(...args) {
  assert.ok(localDocker, 'Docker locality must be verified before engine operations');
  return localDocker.run(stage, ...args);
}
function sql(container, databaseName, statement) {
  return docker('exec', container.id, 'psql', '-X', '--no-password', '-h', '127.0.0.1', '-p', '5432',
    '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', databaseName, '-Atc', statement);
}
async function waitForPostgres(container, {
  run = (timeout, ...args) => localDocker.runWithin(stage, timeout, ...args),
  now = Date.now, wait = (ms) => new Promise((done) => setTimeout(done, ms)),
  timeoutMs = 30_000, intervalMs = 200,
} = {}) {
  const deadline = now() + timeoutMs;
  let lastError;
  const timeout = () => new Error('PostgreSQL final TCP/database readiness timed out', {cause:lastError});
  const probe = (...args) => {
    const remaining = deadline - now();
    if (remaining <= 0) throw timeout();
    return run(Math.min(remaining, 5_000), ...args);
  };
  while (now() < deadline) {
    let check = 'pg_isready';
    try {
      // Image init uses a socket-only temporary server which is then stopped.
      // TCP readiness excludes it; pg_isready alone does NOT prove DB/user access.
      probe('exec', container.id, 'pg_isready', '-h', '127.0.0.1', '-p', '5432',
        '-U', 'postgres', '-d', container.db, '-t', '1');
      check = 'database connection';
      const result = probe('exec', container.id, 'psql', '-X', '--no-password',
        '-h', '127.0.0.1', '-p', '5432', '-U', 'postgres', '-d', container.db,
        '-v', 'ON_ERROR_STOP=1', '-Atc', 'SELECT 1');
      assert.equal(result, '1', 'Unexpected PostgreSQL readiness response');
      return;
    } catch (error) {
      const diagnostic = error.diagnostic;
      const categories = diagnostic?.stderr?.categories || [];
      const readinessStatus = [...categories, ...(diagnostic?.stdout?.categories || [])]
        .some((value) => ['no response', 'rejecting connections'].includes(value));
      const fatalConfiguration = categories.some((value) => ['authentication failed', 'does not exist', 'permission denied'].includes(value));
      const connectionStartup = categories.some((value) => ['connection refused', 'no such file',
        'the database system is starting up', 'the database system is shutting down',
        'the database system is in recovery mode', 'server closed the connection unexpectedly'].includes(value));
      const retryable = diagnostic && !diagnostic.signal && !diagnostic.code && !fatalConfiguration &&
        (check === 'pg_isready' ? [1,2].includes(diagnostic.exit) && readinessStatus : diagnostic.exit === 2 && connectionStartup);
      if (!retryable) throw error;
      lastError = error;
    }
    if (now() >= deadline) throw timeout();
    await wait(Math.min(intervalMs, deadline - now()));
  }
  throw timeout();
}
async function provision(suffix) {
  const name = `bh-s3-${suffix}-${runId.slice(0, 12)}`;
  const db = `bh103_restore_${suffix}_test`;
  const id = docker('run', '-d', '--name', name, '--label', label,
    '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '-e', `POSTGRES_DB=${db}`,
    '-p', '127.0.0.1::5432', '--tmpfs', '/var/lib/postgresql/data', image,
    'postgres', '-c', 'bh103.disposable_cluster=on');
  assert.match(id, /^[a-f0-9]{64}$/);
  const container = { id, name, db };
  owned.push(container);
  const info = JSON.parse(docker('inspect', id))[0];
  assert.equal(info.Config.Labels['barrels.restore-drill'], runId);
  const port = info.NetworkSettings.Ports['5432/tcp'][0];
  assert.equal(port.HostIp, '127.0.0.1');
  assert.match(port.HostPort, /^\d+$/);
  container.url = `postgresql://postgres@127.0.0.1:${port.HostPort}/${db}`;
  await waitForPostgres(container);
  // These provisioning statements are deliberately outside the readiness retry loop.
  assert.equal(sql(container, db, "SELECT current_setting('bh103.disposable_cluster',true)"), 'on');
  assert.equal(sql(container, db, "SELECT count(*) FROM pg_tables WHERE schemaname='public'"), '0');
  sql(container, db, 'CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;');
  return container;
}
async function seed(db) {
  const ids = Object.fromEntries(['location', 'division', 'mapping', 'manager', 'worker', 'membership', 'scope', 'request', 'parent', 'followup', 'grandfollowup', 'approval', 'successor', 'child'].map((key) => [key, randomUUID()]));
  const stamp = '2026-01-01T00:00:00.000Z';
  await db.transaction(async (tx) => {
    await tx.query("INSERT INTO locations(id,code,name) VALUES($1,'DRILL','Synthetic restore location')", [ids.location]);
    await tx.query("INSERT INTO divisions(id,code,name) VALUES($1,'DRILL_EXEC','Synthetic restore division')", [ids.division]);
    await tx.query('INSERT INTO location_divisions(id,location_id,division_id) VALUES($1,$2,$3)', [ids.mapping, ids.location, ids.division]);
    for (const [key, role] of [['manager','DIVISION_MANAGER'], ['worker','TECHNICAL']]) {
      await tx.query(`INSERT INTO users(id,display_name,email,secret_hash,roles,location_ids,created_at,updated_at)
        VALUES($1,$2,$3,'SYNTHETIC-NOT-A-LOGIN-HASH',$4::jsonb,$5::jsonb,$6,$6)`,
        [ids[key], `Synthetic ${key}`, `${key}@example.invalid`, JSON.stringify([role]), JSON.stringify([ids.location]), stamp]);
    }
    await tx.query('INSERT INTO user_location_divisions(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)', [ids.membership,ids.worker,ids.location,ids.division]);
    await tx.query('INSERT INTO user_management_scopes(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)', [ids.scope,ids.manager,ids.location,ids.division]);
    async function request(key, kind, status) {
      const code = `BH-DRILL-${await dbSequence(tx, 'work_request_code_seq')}`;
      const payload = { id: ids[key], code, kind, status, reporterId: ids.manager, locationId: ids.location,
        title: `Synthetic ${key}`, description: 'Synthetic restore proof only', createdAt: stamp, updatedAt: stamp };
      await tx.query('INSERT INTO work_requests(id,reporter_id,idempotency_key,payload,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$5)', [ids[key],ids.manager,`drill-${key}`,payload,stamp]);
    }
    async function task(key, source, fulfillment, predecessor = null) {
      const payload = { id: ids[key], code: `BT-DRILL-${await dbSequence(tx, 'task_code_seq')}`, sourceRequestId: ids[source],
        locationId: ids.location, responsibleDivisionId: ids.division, assigneeId: ids.worker, assigneeName: 'Synthetic worker',
        title: `Synthetic ${key}`, status: fulfillment ? 'RESOLVED' : 'ASSIGNED',
        ...(fulfillment ? { managerDecision: 'CLOSED' } : {}), createdAt: stamp, updatedAt: stamp };
      await tx.query(`INSERT INTO tasks(id,source_request_id,assignee_id,location_id,responsible_division_id,fulfillment_approval_id,predecessor_task_id,payload,created_at,updated_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)`, [ids[key],ids[source],ids.worker,ids.location,ids.division,fulfillment ? ids[source] : null,predecessor ? ids[predecessor] : null,payload,stamp]);
    }
    await request('request','PROBLEM_REPORT','ASSIGNED');
    await task('parent','request',false);
    await task('followup','request',false,'parent');
    await task('grandfollowup','request',false,'followup');
    for (const key of ['approval','successor']) {
      await request(key,'APPROVAL_REQUEST',key === 'approval' ? 'REJECTED' : 'APPROVED');
      await tx.query(`UPDATE work_requests SET source_task_id=$2,approval_location_id=$3,approval_authority_type='DIVISION',
        approval_division_id=$4,fulfillment_division_id=$4,blocks_completion=true,approval_decided_by_id=$5,
        approval_decided_at=$6,approval_decision_reason='Synthetic decision',supersedes_approval_id=$7 WHERE id=$1`,
        [ids[key],ids.parent,ids.location,ids.division,ids.manager,stamp,key === 'successor' ? ids.approval : null]);
    }
    await task('child','successor',true);
    await tx.query(`INSERT INTO task_operational_events
      (id,task_id,event_type,actor_id,instruction_text,follow_up_task_id,idempotency_key,payload_fingerprint,created_at)
      VALUES($1,$2,'FOLLOW_UP_CREATED',$3,'Synthetic follow-up instruction',$4,'drill-followup-1','drill-followup-fingerprint-1',$5)`,
      [randomUUID(),ids.parent,ids.manager,ids.followup,stamp]);
    for (const key of ['parent','child']) {
      await tx.query(`INSERT INTO audit_events(id,actor_id,action,resource_id,resource_type,occurred_at,metadata)
        VALUES($1,$2,'drill.synthetic',$3,'task',$4,'{"synthetic":true}')`, [randomUUID(),ids.manager,ids[key],stamp]);
      await tx.query(`INSERT INTO outbox_events(id,aggregate_id,event_type,occurred_at,payload,deduplication_key)
        VALUES($1,$2,'drill.synthetic',$3,'{"synthetic":true}',$4)`, [randomUUID(),ids[key],stamp,`drill-${key}`]);
    }
  });
}
async function dbSequence(tx, name) { return (await tx.query(`SELECT nextval('${name}') AS n`)).rows[0].n; }
async function snapshot(pool) {
  const tables = (await pool.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows;
  const counts = {};
  const fingerprints = {};
  for (const { tablename } of tables) {
    assert.match(tablename, /^[a-z_]+$/);
    const row = (await pool.query(`SELECT count(*)::int AS n, md5(coalesce(string_agg(j::text, '|' ORDER BY j::text),'')) AS hash FROM (SELECT to_jsonb(t) AS j FROM "${tablename}" t) x`)).rows[0];
    counts[tablename] = row.n;
    fingerprints[tablename] = row.hash;
  }
  const ledger = (await pool.query('SELECT version FROM schema_migrations ORDER BY version')).rows.map((r) => r.version);
  assert.deepEqual(ledger, Array.from({length:19},(_,i)=>i+1));
  assert.equal(counts.schema_initialization,1);
  assert.equal((await pool.query('SELECT origin FROM schema_initialization')).rows[0].origin,'LEGACY');
  // NULL relacl means PostgreSQL's default owner-only ACL, not missing protection.
  // Compare effective ACLs and additionally check actual client-role permissions.
  const security = (await pool.query(`SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity,
    coalesce(c.relacl,acldefault('r',c.relowner))::text AS effective_acl FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' ORDER BY c.relname`)).rows;
  assert.equal(security.every((r)=>r.relrowsecurity),true);
  const clientGrants = (await pool.query(`SELECT count(*)::int AS n FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN (VALUES ('anon'),('authenticated')) roles(name)
    WHERE n.nspname='public' AND c.relkind='r' AND (
      has_table_privilege(roles.name,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      OR has_any_column_privilege(roles.name,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))`)).rows[0].n;
  assert.equal(clientGrants,0);
  const constraints = (await pool.query(`SELECT c.conname,c.contype,c.convalidated,pg_get_constraintdef(c.oid) AS definition FROM pg_constraint c
    JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='public' ORDER BY c.conname`)).rows;
  assert.equal(constraints.filter((c)=>!c.convalidated).length,0);
  const policies = (await pool.query("SELECT * FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname")).rows;
  assert.equal(policies.length,0);
  const defaultPrivileges = (await pool.query(`SELECT pg_get_userbyid(d.defaclrole) AS owner,
    coalesce(n.nspname,'') AS schema,d.defaclobjtype,d.defaclacl::text FROM pg_default_acl d
    LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace ORDER BY owner,schema,d.defaclobjtype`)).rows;
  const sequences = {};
  for (const name of ['task_code_seq','work_request_code_seq']) sequences[name] = (await pool.query(`SELECT last_value,is_called FROM ${name}`)).rows[0];
  const orphan = (await pool.query(`SELECT count(*)::int AS n FROM tasks t LEFT JOIN work_requests r ON r.id=t.source_request_id
    LEFT JOIN users u ON u.id=t.assignee_id LEFT JOIN location_divisions m ON m.location_id=t.location_id AND m.division_id=t.responsible_division_id
    WHERE r.id IS NULL OR u.id IS NULL OR m.id IS NULL`)).rows[0].n;
  assert.equal(orphan,0);
  const linked = (await pool.query(`SELECT count(*)::int AS n FROM work_requests r JOIN tasks p ON p.id=r.source_task_id AND p.location_id=r.approval_location_id
    JOIN users u ON u.id=r.approval_decided_by_id WHERE r.blocks_completion`)).rows[0].n;
  assert.equal(linked,2);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM tasks t JOIN work_requests r ON r.id=t.fulfillment_approval_id AND t.source_request_id=r.id WHERE r.supersedes_approval_id IS NOT NULL')).rows[0].n,1);
  assert.equal((await pool.query(`SELECT count(*)::int AS n FROM tasks child
    JOIN tasks parent ON parent.id=child.predecessor_task_id
    WHERE child.source_request_id=parent.source_request_id`)).rows[0].n,5);
  assert.equal((await pool.query(`SELECT count(*)::int AS n FROM task_operational_events e
    JOIN tasks child ON child.id=e.follow_up_task_id AND child.predecessor_task_id=e.task_id
    WHERE e.event_type='FOLLOW_UP_CREATED'`)).rows[0].n,2);
  const v18Objects = await pool.query(`SELECT c.relname,c.relrowsecurity,
    coalesce(c.relacl,acldefault('r',c.relowner))::text AS effective_acl
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname='task_operational_events'`);
  assert.deepEqual(v18Objects.rows.map((r)=>r.relrowsecurity),[true]);
  assert.equal((await pool.query(`SELECT count(*)::int AS n FROM pg_constraint
    WHERE conname IN ('tasks_v18_predecessor_source_fk','tasks_v18_predecessor_not_self_check',
      'task_operational_events_follow_up_direct_child_fk','task_operational_events_idempotency_shape_check')`)).rows[0].n,4);
  assert.equal((await pool.query(`SELECT count(*)::int AS n FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
    WHERE c.relname IN ('tasks_v18_one_direct_child_unique','task_operational_events_idempotency_unique')
      AND i.indisunique AND i.indisvalid AND i.indisready`)).rows[0].n,2);
  return {ledger,counts,fingerprints,security,constraints,policies,defaultPrivileges,sequences};
}
async function assertV18Behavior(db, pool) {
  const ids = Object.fromEntries(['user','location','division','mapping','request','otherRequest','parent','child','grandchild','crossParent','raceParent','racerOne','racerTwo'].map((key) => [key, randomUUID()]));
  const stamp = '2026-10-01T10:00:00.000Z';
  await db.query(`INSERT INTO locations(id,code,name) VALUES($1,'V18','V18 synthetic location')`, [ids.location]);
  await db.query(`INSERT INTO divisions(id,code,name) VALUES($1,'V18','V18 synthetic division')`, [ids.division]);
  await db.query(`INSERT INTO location_divisions(id,location_id,division_id) VALUES($1,$2,$3)`, [ids.mapping,ids.location,ids.division]);
  await db.query(`INSERT INTO users(id,display_name,email,secret_hash,roles,location_ids,created_at,updated_at)
    VALUES($1,'V18 synthetic actor','v18-actor@example.invalid','SYNTHETIC-NOT-A-LOGIN-HASH','["EXECUTIVE_MANAGER"]'::jsonb,$2::jsonb,$3,$3)`, [ids.user,JSON.stringify([ids.location]),stamp]);
  for (const key of ['request','otherRequest']) await db.query(`INSERT INTO work_requests(id,reporter_id,idempotency_key,payload,created_at,updated_at)
    VALUES($1,$2,$3,'{"kind":"PROBLEM_REPORT","status":"ASSIGNED"}'::jsonb,$4,$4)`, [ids[key],ids.user,`v18-${key}`,stamp]);
  const task = (id, source, predecessor = null) => db.query(`INSERT INTO tasks
    (id,source_request_id,assignee_id,location_id,responsible_division_id,predecessor_task_id,payload,created_at,updated_at)
    VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$8)`, [id,source,ids.user,ids.location,ids.division,predecessor,JSON.stringify({id,sourceRequestId:source,assigneeId:ids.user,status:'ASSIGNED'}),stamp]);
  await task(ids.parent,ids.request);
  await task(ids.child,ids.request,ids.parent);
  await task(ids.grandchild,ids.request,ids.child);
  await assert.rejects(db.query('UPDATE tasks SET predecessor_task_id=id WHERE id=$1',[ids.parent]),(error)=>error.code==='23514');
  await task(ids.crossParent,ids.request);
  await assert.rejects(task(randomUUID(),ids.otherRequest,ids.crossParent),(error)=>error.code==='23503');
  await assert.rejects(task(randomUUID(),ids.request,ids.parent),(error)=>error.code==='23505');
  const event = (id, fingerprint, followUp = ids.child, key = 'v18-idempotency') => db.query(`INSERT INTO task_operational_events
    (id,task_id,event_type,actor_id,instruction_text,follow_up_task_id,idempotency_key,payload_fingerprint,created_at)
    VALUES($1,$2,'FOLLOW_UP_CREATED',$3,'Synthetic idempotency proof',$4,$5,$6,$7)`, [id,ids.parent,ids.user,followUp,key,fingerprint,stamp]);
  await event(randomUUID(),'v18-fingerprint-a');
  await assert.rejects(event(randomUUID(),'v18-fingerprint-b'),(error)=>error.code==='23505');
  await assert.rejects(event(randomUUID(),'v18-invalid-followup',ids.parent,'v18-invalid-followup'),(error)=>error.code==='23503');
  await task(ids.raceParent,ids.otherRequest);
  const results = await Promise.allSettled([task(ids.racerOne,ids.otherRequest,ids.raceParent),task(ids.racerTwo,ids.otherRequest,ids.raceParent)]);
  assert.equal(results.filter((result)=>result.status==='fulfilled').length,1);
  assert.equal(results.filter((result)=>result.status==='rejected' && result.reason?.code==='23505').length,1);
  assert.equal((await pool.query(`SELECT count(*)::int AS n FROM task_operational_events
    WHERE idempotency_key='v18-idempotency' AND payload_fingerprint='v18-fingerprint-a'`)).rows[0].n,1);
}
async function proveV18Rollback(container, Pool, ConfigService, DatabaseService) {
  const db = new DatabaseService(new ConfigService({DATA_STORE:'postgres',DATABASE_URL:container.url}));
  const original = db.runSchemaMigrationV18.bind(db);
  db.runSchemaMigrationV19 = async () => undefined; // Historical v18 rollback proof only.
  db.runSchemaMigrationV18 = async () => undefined;
  try { await db.onModuleInit(); } finally { db.runSchemaMigrationV18 = original; }
  await db.query('CREATE TABLE task_operational_events (id uuid PRIMARY KEY)');
  await assert.rejects(db.onModuleInit());
  const pool = new Pool({connectionString:container.url});
  try {
    assert.deepEqual((await pool.query('SELECT version FROM schema_migrations ORDER BY version')).rows.map((r)=>r.version),Array.from({length:17},(_,i)=>i+1),'v18 rollback ledger');
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM information_schema.columns
      WHERE table_schema='public' AND table_name='tasks' AND column_name='predecessor_task_id'`)).rows[0].n,0,'v18 rollback predecessor column');
  } finally { await pool.end(); await db.onApplicationShutdown(); }
}
async function proveCleanV18(container, Pool, ConfigService, DatabaseService) {
  const db = new DatabaseService(new ConfigService({DATA_STORE:'postgres',DATABASE_URL:container.url}));
  const pool = new Pool({connectionString:container.url});
  try {
    const identity = (await pool.query("SELECT current_database() AS database,current_user AS user,host(inet_server_addr()) AS address,inet_server_port() AS port")).rows[0];
    await db.initializeClean({engine:'postgres',database:container.db,user:identity.user,serverAddress:identity.address,
      serverPort:identity.port,initializationId:randomUUID(),exclusiveProvisioning:true});
    assert.deepEqual((await pool.query('SELECT version FROM schema_migrations ORDER BY version')).rows.map((r)=>r.version),[17,18,19]);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public'")).rows[0].n,22);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM task_operational_events')).rows[0].n,0);
  } finally { await pool.end(); await db.onApplicationShutdown(); }
}
async function main() {
  localDocker = createLocalDocker();
  const gitRoot = realpathSync(execFileSync('git', ['-C', repository, 'rev-parse', '--show-toplevel'], {encoding:'utf8'}).trim());
  assert.equal(gitRoot, repository, 'Helper must reside in the real repository root');
  docker('image','inspect',image); // No automatic pull or dependency installation.
  const apiRequire = createRequire(join(repository, 'apps/api/package.json'));
  apiRequire('reflect-metadata');
  const { Pool } = apiRequire('pg');
  const { ConfigService } = apiRequire('@nestjs/config');
  const { DatabaseService } = apiRequire('./dist/database/database.service.js');
  await withCleanup(async () => {
    stage = 'temporary directory preflight';
    directory = createOwnedTemp(repository);
    stage = 'provision source';
    const source = await provision('source');
    stage = 'provision target';
    const target = await provision('target');
    const rollback = await provision('rollback');
    const clean = await provision('clean');
    assert.notEqual(source.id, target.id);
    stage = 'source migration and synthetic seed';
    database = new DatabaseService(new ConfigService({DATA_STORE:'postgres',DATABASE_URL:source.url}));
    const originalV18 = database.runSchemaMigrationV18.bind(database);
    const originalV19 = database.runSchemaMigrationV19.bind(database);
    database.runSchemaMigrationV19 = async () => undefined;
    database.runSchemaMigrationV18 = async () => undefined;
    try { await database.onModuleInit(); } finally { database.runSchemaMigrationV18 = originalV18; database.runSchemaMigrationV19 = originalV19; }
    const legacyUser = randomUUID(), legacyRequest = randomUUID(), legacyTask = randomUUID(), legacyLocation = randomUUID(), legacyDivision = randomUUID(), legacyMapping = randomUUID();
    await database.query(`INSERT INTO locations(id,code,name) VALUES($1,'LG18','Legacy v17 synthetic location')`,[legacyLocation]);
    await database.query(`INSERT INTO divisions(id,code,name) VALUES($1,'LG18','Legacy v17 synthetic division')`,[legacyDivision]);
    await database.query(`INSERT INTO location_divisions(id,location_id,division_id) VALUES($1,$2,$3)`,[legacyMapping,legacyLocation,legacyDivision]);
    await database.query(`INSERT INTO users(id,display_name,email,secret_hash,roles,location_ids,created_at,updated_at)
      VALUES($1,'Legacy synthetic actor','legacy-v17@example.invalid','SYNTHETIC-NOT-A-LOGIN-HASH','["EXECUTIVE_MANAGER"]'::jsonb,'[]'::jsonb,now(),now())`,[legacyUser]);
    await database.query(`INSERT INTO work_requests(id,reporter_id,idempotency_key,payload,created_at,updated_at)
      VALUES($1,$2,'legacy-v17-request','{"kind":"PROBLEM_REPORT","status":"ASSIGNED"}'::jsonb,now(),now())`,[legacyRequest,legacyUser]);
    await database.query(`INSERT INTO tasks(id,source_request_id,assignee_id,location_id,responsible_division_id,payload,created_at,updated_at)
      VALUES($1,$2,$3,$4,$5,$6::jsonb,now(),now())`,[legacyTask,legacyRequest,legacyUser,legacyLocation,legacyDivision,JSON.stringify({id:legacyTask,sourceRequestId:legacyRequest,assigneeId:legacyUser,status:'ASSIGNED'})]);
    await database.onModuleInit();
    assert.equal((await database.query('SELECT predecessor_task_id FROM tasks WHERE id=$1',[legacyTask])).rows[0].predecessor_task_id,null);
    await seed(database);
    const sourcePool = new Pool({connectionString:source.url}); pools.push(sourcePool);
    await assertV18Behavior(database,sourcePool);
    // Populate both new stores so restore parity proves their data, not just DDL.
    const context = (await sourcePool.query(`SELECT t.id,t.assignee_id,t.payload,c.id AS cycle_id
      FROM tasks t JOIN task_assignment_cycles c ON c.id=t.current_assignment_cycle_id
      JOIN users u ON u.id=t.assignee_id WHERE c.ended_at IS NULL ORDER BY t.id LIMIT 1`)).rows[0];
    assert.ok(context,'synthetic current cycle required');
    await sourcePool.query(`INSERT INTO task_justification_requests(id,assignment_cycle_id,recipient_user_id,kind,created_at)
      VALUES($1,$2,$3,'UNACKNOWLEDGED_ASSIGNMENT',now())`,[randomUUID(),context.cycle_id,context.assignee_id]);
    await sourcePool.query(`INSERT INTO task_reassignment_operations(id,task_id,actor_id,payload_fingerprint,state,result,completed_at)
      VALUES($1,$2,$3,$4,'COMPLETED',$5::jsonb,now())`,[randomUUID(),context.id,context.assignee_id,
      createHash('sha256').update('synthetic-restore-fixture').digest('hex'),JSON.stringify(context.payload)]);
    await sourcePool.query(`INSERT INTO task_reassignment_operations(id,task_id,actor_id,payload_fingerprint,state,aborted_at)
      VALUES($1,$2,$3,$4,'ABORTED',now())`,[randomUUID(),context.id,context.assignee_id,
      createHash('sha256').update('synthetic-aborted-restore-fixture').digest('hex')]);
    await database.onApplicationShutdown();
    database = undefined;
    await proveV18Rollback(rollback,Pool,ConfigService,DatabaseService);
    await proveCleanV18(clean,Pool,ConfigService,DatabaseService);
    const before = await snapshot(sourcePool);
    assert.equal(before.counts.users,4); assert.equal(before.counts.locations,6); // Three v12 canonical seed rows plus legacy, drill and v18 synthetic locations.
    assert.equal(before.counts.work_requests,6); assert.equal(before.counts.tasks,11);
    assert.equal(before.counts.task_justification_requests,1); assert.equal(before.counts.task_reassignment_operations,2);
    console.log(JSON.stringify({phase:'source',version:sql(source,source.db,'SHOW server_version'),schema:19,counts:before.counts,v18Behavior:'PASS',cleanInitialization:'PASS',rollback:'PASS',concurrency:'one_success_one_23505'}));
    stage = 'dump and archive validation';
    directory.validate();
    docker('exec',source.id,'pg_dump','-U','postgres','-d',source.db,'--format=custom','--file=/tmp/drill.dump');
    directory.validate();
    const archive = join(directory.path,`synthetic-${new Date().toISOString().replace(/[:.]/g,'-')}.dump`);
    docker('cp',`${source.id}:/tmp/drill.dump`,archive);
    assert.ok(statSync(archive).size > 0);
    const toc = docker('exec',source.id,'pg_restore','--list','/tmp/drill.dump');
    assert.ok(toc.includes('schema_migrations') && toc.includes('TABLE DATA') && toc.includes('FK CONSTRAINT'));
    const digest = createHash('sha256').update(readFileSync(archive)).digest('hex');
    stage = 'target restore and verification';
    docker('cp',archive,`${target.id}:/tmp/drill.dump`);
    assert.equal(sql(target,target.db,"SELECT count(*) FROM pg_tables WHERE schemaname='public'"),'0');
    docker('exec',target.id,'pg_restore','-U','postgres','--dbname',target.db,'--no-owner','--exit-on-error','--single-transaction','/tmp/drill.dump');
    const targetPool = new Pool({connectionString:target.url}); pools.push(targetPool);
    const after = await snapshot(targetPool);
    assert.deepEqual(after,before);
    stage = 'v19 recovery application startup on restored clone';
    // Isolated cwd prevents dotenv loading; environment is an explicit whitelist.
    // Both existing worker subsystems remain disabled. Bind HTTP only to loopback.
    const recoveryCode = `const {createRequire}=require('node:module');const r=createRequire(${JSON.stringify(join(repository,'apps/api/package.json'))});
      r('reflect-metadata');const {NestFactory}=r('@nestjs/core');const {AppModule}=r('./dist/app.module.js');
      (async()=>{const app=await NestFactory.create(AppModule,{logger:["error"],abortOnError:false});try{app.setGlobalPrefix('api/v1');await app.listen(0,'127.0.0.1');
      const address=app.getHttpServer().address();const res=await fetch('http://127.0.0.1:'+address.port+'/api/v1/health');
      const body=await res.json();if(res.status!==200||body.storage!=='postgres'||!body.persistent)throw Error('recovery_health_failed');
      console.log('V19_RECOVERY_API_STARTUP_PASS');}finally{await app.close();}})().catch(error=>{console.error('recovery_startup_failed: '+String(error.message));process.exitCode=1;});`;
    const recovered = spawnSync(process.execPath,['-e',recoveryCode],{cwd:directory.path,encoding:'utf8',timeout:45000,
      env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,NODE_ENV:'test',DATA_STORE:'postgres',DATABASE_URL:target.url,
        JWT_SECRET:'synthetic-recovery-only-not-a-live-secret-0123456789',AUTH_RENEWABLE_SESSIONS_MODE:'disabled',
        ATTACHMENTS_ENABLED:'false',WEB_PUSH_ENABLED:'false',WEB_PUSH_DELIVERY_ENABLED:'false',DEMO_USERS_ENABLED:'false'}});
    assert.equal(recovered.status,0,'v19 recovery startup: '+String(recovered.stderr).replace(/postgres(?:ql)?:\/\/\S+/gi,'[REDACTED]'));
    assert.ok(recovered.stdout.includes('V19_RECOVERY_API_STARTUP_PASS'));
    assert.deepEqual(await snapshot(targetPool),after,'recovery startup must not mutate restored application data');
    console.log(JSON.stringify({phase:'restored',schema:19,counts:after.counts,allTableFingerprintsMatch:true,
      constraintsSecuritySequencesMatch:true,v19RecoveryApiStartup:"PASS",workersEnabled:false,orphans:0,archiveBytes:statSync(archive).size,archiveSha256:digest,result:'PASS'}));
  }, async () => {
    stage = 'cleanup';
    const closers = [...pools.map((p)=>()=>p.end()), ...(database ? [()=>database.onApplicationShutdown()] : [])];
    const settled = await Promise.allSettled(closers.map((close)=>Promise.resolve().then(close)));
    const cleanup = settled.filter((r)=>r.status === 'rejected').map((r)=>r.reason);
    for (const container of owned.reverse()) {
      try {
        const info = JSON.parse(docker('inspect',container.id))[0];
        assert.equal(info.Config.Labels['barrels.restore-drill'],runId);
        assert.equal(info.Name,`/${container.name}`);
        docker('stop',container.id);
        docker('rm',container.id);
      } catch (error) { cleanup.push(error); }
    }
    if (directory) {
      try { directory.remove(); } catch (error) { cleanup.push(error); }
    }
    if (!cleanup.length) console.log('Disposable containers and temporary archive cleaned.');
    return cleanup;
  });
}
module.exports = { localDockerEndpoint, createLocalDocker, dockerCommand, sanitize, errorReport,
  assertOutsideRepository, createOwnedTemp, withCleanup, waitForPostgres };
if (require.main === module) {
  const command = process.argv.slice(2);
  const report = (error) => { console.error(JSON.stringify({result:'FAIL', ...errorReport(error)})); process.exitCode=1; };
  if (command.length === 1 && command[0] === '--run-synthetic') main().catch(report);
  else if (command.length === 1 && command[0] === '--check-local-docker') {
    try { console.log(createLocalDocker().endpoint); } catch (error) { report(error); }
  } else {
    console.log('Usage: node scripts/disposable-restore-drill.cjs --run-synthetic | --check-local-docker | --help\nRequires verified local Docker, postgres:17-alpine image, installed dependencies and a fresh API build.\nCreates two owned ephemeral containers, bootstraps real schema, dumps/restores synthetic data, then removes both and the temporary dump. Accepts NO database URLs. Runs the built API only on the restored synthetic clone, loopback-only, with Push/attachment workers disabled and an isolated environment/cwd.\n--check-local-docker only validates and prints the local endpoint; creates no resources.');
    process.exitCode = command.length === 0 || (command.length === 1 && command[0] === '--help') ? 0 : 1;
  }
}
