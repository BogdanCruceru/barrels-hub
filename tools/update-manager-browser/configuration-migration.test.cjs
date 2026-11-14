'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createServer } = require('node:http');
const { chromium } = require('../../apps/api/node_modules/playwright-core');

test('isolated migration UI reviews, stages and confirms a no-deploy save without automatic writes or raw errors', async () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8'), calls = [];
  let rejectReview = false;
  const settings = { rootDirectory: '/', dockerfilePath: 'Dockerfile.web', buildCommand: 'NONE', startCommand: 'caddy run --config /etc/caddy/Caddyfile --adapter caddyfile', healthcheckPath: '/', healthcheckTimeout: 60, restartPolicyType: 'ON_FAILURE', restartPolicyMaxRetries: 3, preDeployCommand: 'NONE', legacyConfigFile: 'NONE' };
  const server = createServer((req, res) => {
    res.setHeader('content-type', req.url === '/' ? 'text/html' : 'application/json');
    if (req.url === '/') return res.end(html);
    if (req.url.startsWith('/oauth/devtest-config/migration/')) {
      calls.push(req.url);
      assert.equal(req.method, 'POST'); assert.equal(req.headers['x-update-manager-request'], '1');
      if (req.url.endsWith('/review') && rejectReview) { res.statusCode = 409; return res.end(JSON.stringify({ state: 'BLOCKED', reason: 'INVALID_RESPONSE', raw: 'synthetic-private-detail' })); }
      if (req.url.includes('/save?')) return res.end(JSON.stringify({ state: 'SAVED_WITHOUT_DEPLOYMENT', api: 'UNCHANGED', newDeployments: 0, staged: 'EMPTY', authorizedToDeploy: false }));
      return res.end(JSON.stringify({ state: 'REVIEWED', action: req.url.endsWith('/review') ? 'STAGE' : 'SAVE', reviewId: req.url.endsWith('/review') ? '1'.repeat(64) : '2'.repeat(64), patchId: '70c07655-366c-46ad-b305-0c5cee74bb99', expiresAt: Date.now() + 60000, settings, authorizedToDeploy: false }));
    }
    if (req.url === '/oauth/status' || req.url === '/oauth/devtest-config/status') return res.end(JSON.stringify({ state: 'CONNECTED', authorizedToDeploy: false }));
    res.end('{}');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google/Chrome/Application/chrome.exe'), headless: true, chromiumSandbox: true });
    const context = await browser.newContext();
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const page = await context.newPage(); page.on('dialog', dialog => dialog.accept());
    await page.goto(origin);
    await page.locator('#advanced > summary').click();
    await page.getByText('Migrare configurație Web Development/Test', { exact: true }).click();
    const stage = page.getByRole('button', { name: 'Completează stagingul', exact: true }), save = page.getByRole('button', { name: 'Salvează fără deployment', exact: true });
    assert.equal(await stage.isDisabled(), true); assert.equal(await save.isDisabled(), true); assert.equal(calls.length, 0);
    await page.getByRole('button', { name: 'Verifică changesetul', exact: true }).click();
    await page.waitForFunction(() => !document.getElementById('migration-stage').disabled);
    assert.match(await page.locator('#migration-settings').textContent(), /Dockerfile.web/);
    await stage.click(); await page.waitForFunction(() => !document.getElementById('migration-save').disabled);
    await save.click(); await page.waitForFunction(() => document.getElementById('migration-status').textContent.includes('Configurație salvată fără deployment'));
    assert.equal(calls.length, 3); assert.equal(calls.filter(x => x.includes('/save?')).length, 1); assert.equal(await save.isDisabled(), true);
    rejectReview = true; await page.getByRole('button', { name: 'Verifică changesetul', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('migration-status').textContent.includes('dovezi complete'));
    assert.doesNotMatch(await page.locator('#migration-status').textContent(), /synthetic-private-detail/);
  } finally {
    if (browser) await browser.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
  }
});
