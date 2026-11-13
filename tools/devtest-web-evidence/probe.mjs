// Runs in its own container. Candidate Node/test processes cannot write here.
import { createRequire } from 'node:module';
const require = createRequire('/app/apps/api/package.json');
const { chromium } = require('playwright-core');
const browser = await chromium.launch({ headless: true, args: ['--disable-dev-shm-usage'] });
let passed = 0;
try {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.route('**/*', route => {
    const u = new URL(route.request().url());
    return u.hostname === '127.0.0.1' && ['5173', '3000'].includes(u.port) ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  for (let i = 0; i < 60; i++) { try { if ((await fetch('http://127.0.0.1:3000/api/v1/health/ready')).ok && (await fetch('http://127.0.0.1:5173/')).ok) break; } catch {} await new Promise(r => setTimeout(r, 1000)); }
  const unauthorized = await fetch('http://127.0.0.1:3000/api/v1/tasks');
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
} finally {
  await browser.close();
  await fetch('http://127.0.0.1:5174/done', { method: 'POST' }).catch(() => {});
}
