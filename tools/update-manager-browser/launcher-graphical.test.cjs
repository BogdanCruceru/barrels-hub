'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const http = require('node:http');
const path = require('node:path');
const { runGraphical } = require('./launcher-graphical.cjs');

function fixture(status = 200) {
  const page = new EventEmitter();
  const server = new EventEmitter();
  server.address = () => ({ address: '127.0.0.1', port: 42423 });
  let credential, auth, launch, filter, closed = false, shut = false, userLockClosed = false;
  page.goto = async (url, options) => {
    assert.equal(url, 'http://127.0.0.1:42423/');
    assert.equal(options.waitUntil, 'domcontentloaded');
    if (status === 200) setImmediate(() => page.emit('close'));
    return { status: () => status };
  };
  const browser = new EventEmitter();
  browser.newContext = async options => { auth = options; return { route: async (_pattern, handler) => { filter = handler; }, newPage: async () => page }; };
  browser.close = async () => { closed = true; };
  return {
    deps: {
      acquireLock: async () => ({ close: done => { userLockClosed = true; done(); } }), checkChrome: () => {}, html: 'synthetic',
      startDashboard: async (value, html, oneUse, options) => { credential = value; assert.equal(html, 'synthetic'); assert.equal(oneUse.strong, true); assert.equal(oneUse.expiresAt, undefined); assert.deepEqual(options, { persistentViewer: true, persistentDevtestSession: true, persistentDevtestProjectCredential: true, persistentClientIphone: true, persistentCommercialIphone: true, persistentCommercialApi: true, apiExecutionEnabled: process.env.UPDATE_MANAGER_COMMERCIAL_API_LIVE === '1' }); return server; },
      chromium: { launch: async options => { launch = options; return browser; } },
      shutdown: async (actualServer, lock) => { assert.equal(actualServer, server); assert.ok(lock); shut = true; },
    },
    result: () => ({ credential, auth, launch, filter, closed, shut, userLockClosed }),
  };
}

test('graphical start uses a private one-use credential scoped to loopback and shuts down on close', async () => {
  const f = fixture(); await runGraphical(f.deps); const value = f.result();
  assert.match(value.credential, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(value.auth.httpCredentials, { username: 'operator', password: value.credential, origin: 'http://127.0.0.1:42423' });
  assert.equal(value.auth.serviceWorkers, 'block');
  assert.equal(value.launch.headless, false);
  assert.equal(value.launch.chromiumSandbox, true);
  assert.ok(value.launch.ignoreDefaultArgs.includes('--disable-client-side-phishing-detection'));
  assert.equal(value.closed, true); assert.equal(value.shut, true); assert.equal(value.userLockClosed, true);
  const decision = url => value.filter({ request: () => ({ url: () => url }), fallback: () => 'ALLOW', abort: () => 'BLOCK' });
  assert.equal(decision('http://127.0.0.1:42423/'), 'ALLOW');
  assert.equal(decision('http://127.0.0.1:43187/oauth/callback?code=synthetic'), 'ALLOW');
  assert.equal(decision('https://backboard.railway.com/oauth/auth'), 'ALLOW');
  for (const url of ['http://evil.invalid/', 'http://127.0.0.1:43187/other', 'file:///private', 'https://name:password@evil.invalid/']) assert.equal(decision(url), 'BLOCK');
});

test('failed local authentication closes the browser and server', async () => {
  const f = fixture(401); await assert.rejects(runGraphical(f.deps), /LOCAL_LOGIN_FAILED/);
  assert.equal(f.result().closed, true); assert.equal(f.result().shut, true);
});

test('the graphical launcher does not require a separate live-mode setting', async () => {
  const old = process.env.UPDATE_MANAGER_DEVTEST_WEB_LIVE;
  try { delete process.env.UPDATE_MANAGER_DEVTEST_WEB_LIVE; const f = fixture(); await runGraphical(f.deps); assert.equal(f.result().shut, true); }
  finally { if (old === undefined) delete process.env.UPDATE_MANAGER_DEVTEST_WEB_LIVE; else process.env.UPDATE_MANAGER_DEVTEST_WEB_LIVE = old; }
});

test('real Chrome authenticates to an isolated local server without an operator PIN', { timeout: 30000 }, async () => {
  const chromium = require(path.resolve(__dirname, '../../apps/api/node_modules/playwright-core')).chromium;
  let authenticated = 0, suppliedOrigin;
  const startDashboard = async (credential, _html, oneUse) => {
    assert.equal(oneUse.strong, true);
    const expected = 'Basic ' + Buffer.from('operator:' + credential).toString('base64');
    const server = http.createServer((req, res) => {
      if (req.url !== '/') { res.writeHead(404).end(); return; }
      if (req.headers.authorization !== expected) { res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="synthetic"' }).end(); return; }
      authenticated++; res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }).end('<!doctype html><title>Synthetic</title>');
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); return server;
  };
  const isolated = { launch: async options => {
    const actual = await chromium.launch({ ...options, headless: true, args: ['--disable-background-networking'] });
    return {
      once: (...args) => actual.once(...args), close: () => actual.close(),
      newContext: async options => {
        suppliedOrigin = options.httpCredentials.origin;
        const context = await actual.newContext(options);
        await context.route('**/*', route => new URL(route.request().url()).origin === suppliedOrigin ? route.continue() : route.abort());
        return { route: (...args) => context.route(...args), newPage: async () => {
          const page = await context.newPage(), goto = page.goto.bind(page);
          page.goto = async (...args) => { const response = await goto(...args); setImmediate(() => void page.close()); return response; };
          return page;
        } };
      },
    };
  } };
  await runGraphical({ acquireLock: async () => ({ close: callback => callback() }), startDashboard, html: 'synthetic', chromium: isolated, headless: true });
  assert.match(suppliedOrigin, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(authenticated, 1);
});

test('real graphical launcher leaves confirmation pending until the operator accepts or cancels', { timeout: 30000 }, async () => {
  const chromium = require(path.resolve(__dirname, '../../apps/api/node_modules/playwright-core')).chromium;
  let resolvePage, receiveDialog, mutations = 0;
  const pageReady = new Promise(resolve => { resolvePage = resolve; });
  const startDashboard = async () => {
    const server = http.createServer((req, res) => {
      if (req.url === '/save' && req.method === 'POST') { mutations++; res.writeHead(204).end(); return; }
      res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>Synthetic confirmation</title>');
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); return server;
  };
  const isolated = { launch: async options => {
    const actual = await chromium.launch({ ...options, headless: true });
    return { once: (...args) => actual.once(...args), close: () => actual.close(), newContext: async options => {
      const context = await actual.newContext(options);
      await context.route('**/*', route => new URL(route.request().url()).origin === options.httpCredentials.origin ? route.continue() : route.abort());
      return { route: (...args) => context.route(...args), newPage: async () => {
        const page = await context.newPage(), on = page.on.bind(page), goto = page.goto.bind(page);
        // Observe only the listener installed by the real launcher. A separate
        // test listener would itself suppress Playwright's automatic dismissal.
        page.on = (event, handler) => on(event, event === 'dialog' ? dialog => { receiveDialog?.(dialog); handler(dialog); } : handler);
        page.goto = async (...args) => { const response = await goto(...args); resolvePage(page); return response; };
        return page;
      } };
    } };
  } };
  const running = runGraphical({ acquireLock: async () => ({ close: callback => callback() }), startDashboard, html: 'synthetic', chromium: isolated, headless: true });
  const page = await pageReady;
  try {
    for (const accepted of [false, true]) {
      const seen = new Promise(resolve => { receiveDialog = resolve; });
      let settled = false;
      const decision = page.evaluate(async () => { const ok = confirm('Synthetic configuration save'); if (ok) await fetch('/save', { method: 'POST' }); return ok; }).then(value => { settled = true; return value; });
      const dialog = await seen;
      await new Promise(resolve => setTimeout(resolve, 50));
      assert.equal(settled, false); assert.equal(mutations, 0);
      if (accepted) await dialog.accept(); else await dialog.dismiss();
      assert.equal(await decision, accepted); assert.equal(mutations, accepted ? 1 : 0);
    }
  } finally { await page.close(); await running; }
});
