// Shared local/Actions execution of the existing isolated tests. No report or
// deployment capability is created here. Only the Actions wrapper emits reports.
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';

export const expectedPostgresStartup = error => error?.code !== 'ETIMEDOUT' && /no response|rejecting connections/i.test(String(error?.stdout ?? ''));

export function assertContainerIsolation(c, run, expectedNetwork, expectedBinds) {
  if (c.Config.Labels?.['barrelhub.evidence'] !== run || c.HostConfig.NetworkMode !== expectedNetwork || c.HostConfig.Privileged || Object.keys(c.HostConfig.PortBindings ?? {}).length || (c.Mounts ?? []).some(m => m.Type === 'volume' || m.Type === 'bind' && m.RW) || (c.Mounts ?? []).filter(m => m.Type === 'bind').length !== expectedBinds) throw Error('ISOLATION_NOT_DEMONSTRATED');
  if (expectedBinds && (c.Config.User !== '1000:1000' || !c.HostConfig.ReadonlyRootfs || !c.HostConfig.CapDrop?.includes('ALL') || !c.HostConfig.SecurityOpt?.some(v => v === 'no-new-privileges' || v === 'no-new-privileges:true'))) throw Error('CONTAINER_HARDENING_UNVERIFIED');
  for (const entry of c.Config.Env ?? []) {
    const separator = entry.indexOf('='), key = entry.slice(0, separator), value = entry.slice(separator + 1);
    if (value && /TOKEN|SECRET|PASSWORD|DATABASE_URL|PROXY/i.test(key) && !(key === 'POSTGRES_PASSWORD' && value === 'temporary')) throw Error('UNEXPECTED_RUNTIME_CREDENTIAL');
  }
}

export async function runContainers({ root, trusted, postgresImage, image: suppliedImage, webOnly = false, integrationOnly = false, browserOnly = false }) {
  const run = randomUUID(), label = 'barrelhub.evidence=' + run;
  const image = suppliedImage ?? 'devtest-web-evidence:' + run;
  const owned = [], nonce = randomBytes(32).toString('hex');
  let phase = 'docker-preflight';
  const cmd = (args, timeout = 30000) => execFileSync('docker', args, { encoding: 'utf8', timeout, maxBuffer: 2 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const inspect = name => JSON.parse(cmd(['inspect', name]))[0];
  const proxyArgs = ['HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','NO_PROXY','http_proxy','https_proxy','all_proxy','no_proxy'].flatMap(key => ['-e', key + '=']);
  const create = (name, args, expectedNetwork, expectedBinds = 0) => {
    cmd(['create', '--name', name, '--label', label, ...proxyArgs, ...args]); owned.push(name);
    const c = inspect(name);
    assertContainerIsolation(c, run, expectedNetwork, expectedBinds);
    return name;
  };
  const attached = (name, timeout = 300000) => {
    const output = cmd(['start', '-a', name], timeout);
    if (inspect(name).State.ExitCode !== 0) {
      const logs = spawnSync('docker', ['logs', '--tail', '50', name], { encoding: 'utf8', timeout: 30000 });
      const error = Error('ISOLATED_CONTAINER_FAILED'); error.stdout = logs.stdout; error.stderr = logs.stderr; throw error;
    }
    return output;
  };
  const limits = ['--user=1000:1000', '--cap-drop=ALL', '--security-opt=no-new-privileges', '--pids-limit=512', '--memory=5g', '--cpus=2', '--read-only', '--tmpfs=/tmp:rw,nosuid,size=512m,mode=1777', '--tmpfs=/work:rw,exec,nosuid,nodev,size=3g,mode=1777', '--shm-size=256m', '-e', 'HOME=/tmp/home'];
  const counts = {}, read = output => {
    const rows = output.split('\n').filter(l => l.startsWith('{"passed":'));
    return rows.map(line => { const r = JSON.parse(line); if (!Number.isSafeInteger(r.passed) || r.passed < 1 || r.failed !== 0 || r.skipped !== 0) throw Error('INCOMPLETE_TEST_GROUP'); return r; });
  };
  const sandbox = (name, input, mode, net) => create(name, [...limits, '--network=' + net, '-v', `${trusted}:/trusted:ro`, '-v', `${join(root, 'web/apps/web')}:/candidate:ro`, '-v', `${join(root, input)}:/input:ro`, ...(mode === 'server' ? ['-e', 'EVIDENCE_CONTROL_NONCE=' + nonce] : []), image, 'bash', '/trusted/sandbox.sh', mode], net, 3);
  try {
    cmd(['version', '--format', '{{.Server.Version}}']);
    if (!suppliedImage) { phase = 'trusted-toolchain'; cmd(['build', '-f', join(trusted, 'Dockerfile'), '-t', image, join(root, 'verifier')], 600000); }
    if (webOnly) {
      phase = 'web-vitest-build'; const result = read(attached(sandbox('devtest-web-' + run, 'verifier', 'web', 'none')));
      if (result.length !== 1) throw Error('WEB_TEST_GROUP_INCOMPLETE'); return { 'web-vitest': result[0] };
    }
    phase = 'temporary-postgres-image'; cmd(['pull', postgresImage], 300000);
    const pg = 'devtest-pg-' + run;
    phase = 'postgres-isolation';
    create(pg, ['--network=none', '--tmpfs=/var/lib/postgresql/data:rw,size=1g', '-e', 'POSTGRES_PASSWORD=temporary', '-e', 'POSTGRES_DB=compatibility_test', postgresImage, 'postgres', '-c', 'bh103.disposable_cluster=on'], 'none');
    cmd(['start', pg]);
    let ready = false;
    for (let i = 0; i < 60; i++) { try { cmd(['exec', pg, 'pg_isready', '-U', 'postgres', '-d', 'compatibility_test']); ready = true; break; } catch (error) { if (!expectedPostgresStartup(error)) throw error; } await new Promise(r => setTimeout(r, 1000)); }
    if (!ready) throw Error('TEMPORARY_POSTGRES_NOT_READY');
    const network = 'container:' + inspect(pg).Id;
    if (!integrationOnly && !browserOnly) {
      phase = 'web-vitest-build'; const web = read(attached(sandbox('devtest-web-' + run, 'verifier', 'web', 'none')));
      if (web.length !== 1) throw Error('WEB_TEST_GROUP_INCOMPLETE'); counts['web-vitest'] = web[0];
    }
    if (!browserOnly) {
      phase = 'api-postgres-tests'; const api = read(attached(sandbox('devtest-tests-' + run, 'api', 'api', network)));
      if (api.length !== 2) throw Error('API_TEST_GROUPS_INCOMPLETE');
      counts['api-contracts'] = api[0]; counts['postgres-first-administrator'] = api[1];
    }
    phase = 'real-api-fixture'; const server = sandbox('devtest-api-' + run, 'api', 'server', network); cmd(['start', server]);
    phase = 'real-browser-probe';
    const probe = create('devtest-probe-' + run, [...limits, '--network=' + network, '-v', `${trusted}:/trusted:ro`, '-e', 'EVIDENCE_CONTROL_NONCE=' + nonce, image, 'node', '/trusted/probe.mjs'], network, 1);
    const result = read(attached(probe));
    if (result.length !== 2) throw Error('REAL_TEST_GROUPS_INCOMPLETE');
    counts['real-web-api-read-only'] = result[0]; counts['real-web-api-write-permissions'] = result[1];
    if (cmd(['wait', server], 60000) !== '0') throw Error('REAL_API_FIXTURE_FAILED');
    console.log('ISOLATED_POSTGRES_BROWSER_PASS');
    return counts;
  } catch (error) {
    const sanitize = value => String(value ?? '').replaceAll(nonce, '[control]').replace(/eyJ[A-Za-z0-9_.-]+/g, '[jwt]').replaceAll('3456', '[synthetic-pin]').replaceAll('postgres:temporary@', 'postgres:[synthetic]@');
    const messages = [sanitize(error.stdout), sanitize(error.stderr)];
    for (const name of owned) {
      try {
        const result = spawnSync('docker', ['logs', '--tail', '65', name], { encoding: 'utf8', timeout: 30000 });
        const logs = String(result.stdout ?? '') + String(result.stderr ?? '');
        messages.push(logs.replaceAll(nonce, '[control]').replace(/eyJ[A-Za-z0-9_.-]+/g, '[jwt]').replaceAll('3456', '[synthetic-pin]').replaceAll('postgres:temporary@', 'postgres:[synthetic]@'));
      } catch {}
    }
    writeFileSync(join(root, 'isolated-failure.txt'), phase + '\n' + messages.join('\n').slice(-16000));
    throw Error('ISOLATED_CHECK_FAILED:' + phase + ':' + (error.code ?? (/^[A-Z_]+$/.test(error.message) ? error.message : 'TEST_FAILURE')));
  }
  finally {
    for (const name of owned.reverse()) {
      try { if (inspect(name).Config.Labels?.['barrelhub.evidence'] === run) cmd(['rm', '-f', name]); } catch { console.error('TEMPORARY_CONTAINER_CLEANUP_UNCONFIRMED'); }
    }
    if (!suppliedImage) { try { cmd(['image', 'rm', image]); } catch {} }
  }
}
