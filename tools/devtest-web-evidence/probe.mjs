// Runs in its own container. Candidate Node/test processes cannot write here.
import { createRequire } from 'node:module';
const require = createRequire('/app/apps/api/package.json');
const { chromium } = require('playwright-core');
const nonce = process.env.EVIDENCE_CONTROL_NONCE;
if (!nonce || !/^[a-f0-9]{64}$/.test(nonce)) throw Error('CONTROL_BINDING_REQUIRED');
const control = async (path, method = 'GET') => {
  const response = await fetch('http://127.0.0.1:5174/' + path, { method, headers: { 'x-evidence-control': nonce } });
  if (!response.ok) throw Error('TRUSTED_POSTGRES_ASSERTION_FAILED');
  return path === 'done' ? null : response.json();
};
const api = async (path, body, token, key) => fetch('http://127.0.0.1:3000/api/v1/' + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}), ...(key ? { 'idempotency-key': key } : {}) }, body: JSON.stringify(body) });
const login = async username => { const response = await api('auth/login', { username, pin: '3456' }); if (response.status !== 201) throw Error('REAL_LOGIN_FAILED'); return response.json(); };
const browser = await chromium.launch({ headless: true, args: ['--disable-dev-shm-usage'] });
let passed = 0;
try {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.route('**/*', route => {
    const u = new URL(route.request().url());
    return u.hostname === '127.0.0.1' && ['5173', '3000'].includes(u.port) ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', error => console.error('ISOLATED_BROWSER_ERROR ' + JSON.stringify(error.message.slice(0, 900))));
  for (let i = 0; i < 60; i++) { try { if ((await fetch('http://127.0.0.1:3000/api/v1/health/ready')).ok && (await fetch('http://127.0.0.1:5173/')).ok) break; } catch {} await new Promise(r => setTimeout(r, 1000)); }
  const unauthorized = await fetch('http://127.0.0.1:3000/api/v1/requests/tasks');
  if (unauthorized.status !== 401) throw Error('REAL_API_AUTH_GUARD_FAILED');
  passed++;
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle', timeout: 60000 });
  await page.getByLabel('Nume utilizator', { exact: true }).fill('ci.web');
  await page.getByLabel('PIN', { exact: true }).fill('3456');
  const loginResponse = page.waitForResponse(r => r.url().endsWith('/api/v1/auth/login') && r.request().method() === 'POST' && r.status() === 201);
  await page.getByRole('button', { name: 'Intră în aplicație', exact: true }).click();
  await loginResponse;
  // Candidate's actual browser API client, not a mocked fetch or hand-written request.
  const summary = await page.evaluate(async () => {
    const client = await import('/src/api.ts');
    const session = await client.login({ username: 'ci.web', pin: '3456' });
    const me = await client.getMe(session.accessToken);
    const tasks = await client.listTasks(session.accessToken);
    return { user: me.displayName, tasks: Array.isArray(tasks) ? tasks.length : null };
  });
  if (summary.user !== 'Isolated CI' || summary.tasks !== 0) throw Error('REAL_WEB_API_READ_ONLY_FAILED');
  passed++;
  console.log(JSON.stringify({ passed, failed: 0, skipped: 0 }));
  const fixture = await control('fixture');
  await context.close();
  const writer = await browser.newContext({ serviceWorkers: 'block' });
  const unexpected = [];
  await writer.route('**/*', route => {
    const request = route.request(), u = new URL(request.url());
    if (u.hostname !== '127.0.0.1' || !['5173', '3000'].includes(u.port)) return route.abort();
    if (!['GET', 'HEAD'].includes(request.method()) && !['/api/v1/auth/login', '/api/v1/requests'].includes(u.pathname)) { unexpected.push('UNEXPECTED_WRITE_ROUTE'); return route.abort(); }
    return route.continue();
  });
  const form = await writer.newPage();
  await form.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
  await form.getByLabel('Nume utilizator', { exact: true }).fill('ci.reporter');
  await form.getByLabel('PIN', { exact: true }).fill('3456');
  const writerLogin = form.waitForResponse(r => r.url().endsWith('/api/v1/auth/login') && r.status() === 201);
  await form.getByRole('button', { name: 'Intră în aplicație', exact: true }).click(); await writerLogin;
  const reporter = await login('ci.reporter');
  let writes = 0, assertions = 0;
  for (const kind of ['PROBLEM_REPORT', 'SUGGESTION', 'APPROVAL_REQUEST']) {
    await form.goto('http://127.0.0.1:5173/new?kind=' + kind, { waitUntil: 'networkidle' });
    await form.getByLabel(/^Locația/).selectOption(fixture.locationId);
    await form.getByLabel('Titlu', { exact: true }).fill('CI ' + kind);
    await form.getByLabel('Descriere', { exact: true }).fill('Synthetic description ' + kind);
    if (kind === 'SUGGESTION') await form.getByLabel('Care este beneficiul așteptat?', { exact: true }).fill('Synthetic benefit');
    if (kind === 'APPROVAL_REQUEST') await form.getByLabel('Ce decizie soliciți?', { exact: true }).fill('Synthetic decision');
    // Browser form sends an invalid title to the real server, then recovers.
    await form.getByLabel('Titlu', { exact: true }).fill('x');
    const invalid = form.waitForResponse(r => r.url().endsWith('/api/v1/requests') && r.request().method() === 'POST');
    await form.getByRole('button', { name: 'Trimite cererea', exact: true }).click();
    if ((await invalid).status() !== 400) throw Error('FORM_SERVER_VALIDATION_FAILED');
    assertions++;
    await form.getByLabel('Titlu', { exact: true }).fill('CI ' + kind);
    const created = form.waitForResponse(r => r.url().endsWith('/api/v1/requests') && r.request().method() === 'POST');
    await form.getByRole('button', { name: 'Trimite cererea', exact: true }).click();
    const response = await created;
    if (response.status() !== 201) throw Error('REAL_FORM_WRITE_FAILED');
    assertions++;
    const requestBody = response.request().postDataJSON(), key = response.request().headers()['idempotency-key'], saved = await response.json();
    const replay = await form.evaluate(async ({ body, key }) => {
      const client = await import('/src/api.ts');
      const session = await client.login({ username: 'ci.reporter', pin: '3456' });
      const result = await client.createRequest(session.accessToken, body, key);
      return { id: result.id, requests: (await client.listRequests(session.accessToken)).length };
    }, { body: requestBody, key });
    if (!key || replay.id !== saved.id || replay.requests !== ++writes) throw Error('REAL_IDEMPOTENCY_FAILED');
    const actualReplay = await api('requests', requestBody, reporter.accessToken, key);
    if (actualReplay.status !== 201 || (await actualReplay.json()).id !== saved.id) throw Error('REAL_API_REPLAY_FAILED');
    assertions++;
  }
  const errors = await form.evaluate(async ({ locationId }) => {
    const client = await import('/src/api.ts');
    const restricted = await client.login({ username: 'ci.denied', pin: '3456' });
    const body = { kind: 'SUGGESTION', locationId, title: 'Forbidden synthetic', description: 'Must not persist', expectedBenefit: 'None' };
    const outcomes = [];
    for (const token of [restricted.accessToken, 'invalid-synthetic-session']) {
      try { await client.createRequest(token, body, crypto.randomUUID()); outcomes.push(0); } catch (error) { outcomes.push(error.status); }
    }
    const allowed = await client.login({ username: 'ci.reporter', pin: '3456' });
    try { await client.createRequest(allowed.accessToken, { ...body, kind: 'PROBLEM_REPORT', assigneeId: restricted.principal.userId, dueAt: new Date(Date.now() + 86400000).toISOString() }, crypto.randomUUID()); outcomes.push(0); } catch (error) { outcomes.push(error.status); }
    return outcomes;
  }, fixture);
  if (JSON.stringify(errors) !== '[403,401,403]' || unexpected.length) throw Error('REAL_PERMISSION_BOUNDARY_FAILED');
  assertions++;
  // These calls never execute candidate JavaScript. A browser-level fetch shim
  // cannot forge real API status codes or the final independent SQL footprint.
  const denied = await login('ci.denied');
  const forbidden = { kind: 'SUGGESTION', locationId: fixture.locationId, title: 'Forbidden synthetic', description: 'Must not persist', expectedBenefit: 'None' };
  for (const [token, body, expected] of [[denied.accessToken, forbidden, 403], ['invalid-synthetic-session', forbidden, 401], [reporter.accessToken, { ...forbidden, kind: 'PROBLEM_REPORT', assigneeId: fixture.deniedId, dueAt: new Date(Date.now() + 86400000).toISOString() }, 403]]) {
    if ((await api('requests', body, token, crypto.randomUUID())).status !== expected) throw Error('REAL_API_PERMISSION_FAILED'); assertions++;
  }
  // Independent SQL assertions, not browser assertions, establish the footprint.
  const footprint = await control('assert', 'POST');
  if (footprint.status !== 'VERIFIED') throw Error('POSTGRES_FOOTPRINT_UNVERIFIED');
  assertions++;
  console.log(JSON.stringify({ passed: assertions, failed: 0, skipped: 0 }));
} finally {
  await browser.close();
  await control('done', 'POST').catch(() => {});
}
