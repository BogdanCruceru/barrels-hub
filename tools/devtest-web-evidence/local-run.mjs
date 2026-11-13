// Local isolated proof only. It cannot mint an authenticated Actions capability.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { resolve, join, basename, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = resolve(process.argv[2] ?? '');
if (dirname(root) !== resolve('.') || !basename(root).startsWith('.browser-launch-evidence-integration-')) throw Error('ISOLATED_LOCAL_ROOT_REQUIRED');
const source = JSON.parse(readFileSync(join(root, 'sources.json')));
const original = resolve('tools/devtest-web-evidence'), trusted = join(root, 'trusted-' + randomUUID());
mkdirSync(trusted);
for (const file of readdirSync(original)) copyFileSync(join(original,file), join(trusted,file));
const { runContainers } = await import(pathToFileURL(join(trusted, 'container-runner.mjs')).href);
const policy = JSON.parse(readFileSync(join(trusted, 'policy.json')));
try {
  const webOnly = process.argv.includes('--web-only');
  const integrationOnly = process.argv.includes('--integration-only');
  const browserOnly = process.argv.includes('--browser-only');
  const tests = await runContainers({ root, trusted, postgresImage: 'postgres:17.6-bookworm@sha256:f3bd19c606e442c3d7bdfa8002e03fe260a1023351e0ea4598032022b68dd6e3', image: process.argv[3], webOnly, integrationOnly, browserOnly });
  const bundle = ['container-runner.mjs','server.spec.ts','probe.mjs','sandbox.sh','check-vitest.mjs','Dockerfile','policy.json'].map(name => [name, createHash('sha256').update(readFileSync(join(trusted,name))).digest('hex')]);
  bundle.push(['CreateRequestPage.mounted.spec.tsx', createHash('sha256').update(readFileSync(join(root,'verifier/apps/web/src/CreateRequestPage.mounted.spec.tsx'))).digest('hex')]);
  const payload = { source: 'LOCAL_ISOLATED_TEST', ...source, verifierBundleSha256: createHash('sha256').update(JSON.stringify(bundle)).digest('hex'), version: policy.version, generatedAt: new Date().toISOString(), tests, restore: 'NOT_TESTED' };
  writeFileSync(join(root, webOnly ? 'local-result-web-only.json' : integrationOnly ? 'local-result-integration-only.json' : browserOnly ? 'local-result-browser-only.json' : 'local-result.json'), JSON.stringify({ payload, digest: createHash('sha256').update(JSON.stringify(payload)).digest('hex') }, null, 2));
  console.log('LOCAL_ONLY_RESULT_SAVED');
} catch (error) { console.error(error.message); process.exitCode = 1; }
