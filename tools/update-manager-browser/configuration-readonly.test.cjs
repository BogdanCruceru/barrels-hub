'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createServer } = require('node:http');
const { chromium } = require('../../apps/api/node_modules/playwright-core');

test('saved configuration is checked automatically and manually without migration, with clear failures, expiry and logout', { timeout: 30000 }, async () => {
  let mode = 'MATCH', reads = 0, gate = null, release, shortExpiry = false;
  const writes = [], html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const report = () => {
    const now = Date.now();
    const diagnostics = {
      INCOMPLETE_ID: { field: 'data.environmentStagedChanges.id', reason: 'INVALID_UUID', value: 'synthetic-private-value' },
      INCOMPLETE_STATUS: { field: 'data.environmentStagedChanges.status', reason: 'IN_PROGRESS' },
      INCOMPLETE_PATCH: { field: 'data.environmentStagedChanges.patch', reason: 'NULL_VALUE' },
      UNTRUSTED_FIELD: { field: 'synthetic-private-field<script>unsafe</script>', reason: 'INVALID_UUID' },
      UNTRUSTED_REASON: { field: 'data.environmentStagedChanges.id', reason: 'synthetic-private-reason' },
    }, diagnostic = diagnostics[mode] || null;
    return { source: 'RAILWAY_OAUTH', targetId: 'development-test', projectId: 'a7e9f609-19e0-43c6-bb00-0f2b0f3e6941', environmentId: 'd1e67287-4880-47c7-aae5-f98f48141298', serviceId: '424378c4-f2a9-48b1-a95c-620871339aa8', observedAt: new Date(now).toISOString(), expiresAt: new Date(now + (shortExpiry ? 700 : 30000)).toISOString(), reviewExpiresAt: new Date(now + (shortExpiry ? 1400 : 300000)).toISOString(), status: diagnostic ? 'UNKNOWN' : mode === 'WRONG_TARGET' ? 'MATCH' : mode, reasons: diagnostic ? ['INCOMPLETE_RESPONSE'] : mode === 'MISMATCH' ? ['DOCKERFILE_PATH'] : mode === 'UNKNOWN' ? ['READ_FAILED'] : [], diagnostic, staged: diagnostic ? 'UNKNOWN' : 'EMPTY', webDeploymentId: '22222222-2222-4222-8222-222222222222', apiDeploymentId: '33333333-3333-4333-8333-333333333333', webSha: 'b'.repeat(40), apiSha: 'a'.repeat(40), effectiveDeploymentConfiguration: 'UNKNOWN', authorizedToDeploy: false, extra: 'synthetic-private-provider-detail' };
  };
  const server = createServer(async (req, res) => {
    if (req.method !== 'GET') writes.push(req.url);
    res.setHeader('content-type', req.url === '/' ? 'text/html' : 'application/json');
    if (req.url === '/') return res.end(html);
    if (req.url === '/oauth/status' || req.url === '/oauth/devtest-config/status') return res.end(JSON.stringify({ state: 'CONNECTED', authorizedToDeploy: false }));
    if (req.url === '/oauth/devtest-config/check') {
      reads++; if (gate) await gate;
      const saved = report(); if (mode === 'WRONG_TARGET') saved.serviceId = '11111111-1111-4111-8111-111111111111';
      return res.end(JSON.stringify({ savedConfiguration: saved, authorizedToDeploy: false }));
    }
    res.end('{}');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google/Chrome/Application/chrome.exe'), headless: true, chromiumSandbox: true });
    const context = await browser.newContext();
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const page = await context.newPage(), status = page.locator('#devtest-config-status'), details = page.locator('#devtest-config-evidence');
    await page.goto(origin); await page.waitForFunction(() => document.getElementById('devtest-config-status').textContent.includes('este validă'));
    assert.equal(reads, 1); assert.deepEqual(writes, []); assert.match(await status.textContent(), /Staged: 0/); assert.match(await details.textContent(), /nu autorizează instalarea/);
    const verify = page.getByRole('button', { name: 'Verifică configurația DevTest', exact: true });
    mode = 'MISMATCH'; await verify.click(); await page.waitForFunction(() => document.getElementById('devtest-config-evidence').textContent.includes('Calea Dockerfile.web lipsește'));
    assert.match(await status.textContent(), /neconformă/);
    const technical = page.locator('#devtest-config-response-diagnostic');
    for (const [next, field, message] of [['INCOMPLETE_ID', 'id', 'format UUID valid'], ['INCOMPLETE_STATUS', 'status', 'în curs de aplicare'], ['INCOMPLETE_PATCH', 'patch', 'Câmpul este null']]) {
      mode = next; await verify.click(); await page.waitForFunction(field => document.getElementById('devtest-config-evidence').textContent.includes('Câmp respins: data.environmentStagedChanges.' + field + '.'), field);
      assert.match(await details.textContent(), new RegExp(message)); assert.match(await technical.textContent(), /INCOMPLETE_RESPONSE/); assert.match(await technical.textContent(), new RegExp('data.environmentStagedChanges.' + field));
    }
    for (const next of ['UNTRUSTED_FIELD', 'UNTRUSTED_REASON']) {
      mode = next; await verify.click(); await page.waitForFunction(() => !document.getElementById('check-devtest-config').disabled);
      assert.doesNotMatch(await details.textContent(), /Câmp respins/); assert.doesNotMatch(await page.locator('body').textContent(), /synthetic-private|unsafe/);
    }
    mode = 'UNKNOWN'; await verify.click(); await page.waitForFunction(() => document.getElementById('devtest-config-evidence').textContent.includes('Railway nu a putut fi citit'));
    assert.doesNotMatch(await technical.textContent(), /environmentStagedChanges/);
    mode = 'WRONG_TARGET'; await verify.click(); await page.waitForFunction(() => document.getElementById('devtest-config-status').textContent.includes('dovada nu a putut fi confirmată'));
    assert.doesNotMatch(await page.locator('body > header').textContent(), /synthetic-private-provider-detail/);
    mode = 'MATCH'; shortExpiry = true; await verify.click(); await page.waitForFunction(() => document.getElementById('devtest-config-status').textContent.includes('dovada proaspătă a expirat'));
    await page.waitForFunction(() => document.getElementById('devtest-config-status').textContent.includes('a expirat. Verifică din nou'));
    mode = 'INCOMPLETE_ID'; await verify.click(); await page.waitForFunction(() => document.getElementById('devtest-config-response-diagnostic').textContent.includes('INVALID_UUID') || document.getElementById('devtest-config-response-diagnostic').textContent.includes('format UUID valid'));
    await page.waitForFunction(() => document.getElementById('devtest-config-status').textContent.includes('a expirat. Verifică din nou')); assert.equal(await technical.textContent(), '');
    shortExpiry = false; gate = new Promise(resolve => { release = resolve; }); const count = reads;
    await verify.click(); await page.waitForFunction(() => document.getElementById('check-devtest-config').disabled);
    assert.equal(reads, count + 1);
    await page.getByRole('button', { name: 'Închide sesiunea', exact: true }).click(); release(); gate = null;
    await page.waitForFunction(() => document.getElementById('oauth-status').textContent.includes('Sesiunea a fost închisă'));
    assert.doesNotMatch(await status.textContent(), /este validă/); assert.equal(await verify.isDisabled(), true);
    assert.equal(await technical.textContent(), ''); assert.doesNotMatch(await details.textContent(), /Câmp respins/);
    assert.deepEqual(writes, ['/logout']);
  } finally { if (release) release(); if (browser) await browser.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});
