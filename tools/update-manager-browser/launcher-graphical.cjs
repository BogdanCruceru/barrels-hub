'use strict';

// The browser and its one-use local credential belong to this process only.
// OAuth and release credentials are not passed to Chrome by this launcher.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { homedir } = require('node:os');
const { spawnSync } = require('node:child_process');
const { acquireLock, buildDashboard, checkChrome, shutdown } = require('./launcher.cjs');

const root = path.resolve(__dirname, '../..');
const chrome = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google/Chrome/Application/chrome.exe');

async function runGraphical(deps = {}) {
  if (process.platform !== 'win32') throw Error('WINDOWS_REQUIRED');
  const lockName = crypto.createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 24);
  const lock = await (deps.acquireLock || acquireLock)(`\\\\.\\pipe\\barrelhub-browser-${lockName}`);
  let server, browser, userLock;
  try {
    // One graphical session per Windows user prevents another worktree from
    // changing the shared project credential during a pending confirmation.
    const userName = crypto.createHash('sha256').update(homedir().toLowerCase()).digest('hex').slice(0, 24);
    userLock = await (deps.acquireLock || acquireLock)(`\\\\.\\pipe\\barrelhub-graphical-user-${userName}`);
    (deps.checkChrome || checkChrome)();
    const start = deps.startDashboard || require((deps.buildDashboard || buildDashboard)()).startBrowserDashboard;
    const html = deps.html ?? fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
    const credential = crypto.randomBytes(32).toString('base64url');
    server = await start(credential, html, { expiresAt: Date.now() + 120000, strong: true }, { persistentViewer: true, persistentDevtestSession: true, persistentDevtestProjectCredential: true, persistentClientIphone: true, persistentCommercialIphone: true, persistentCommercialApi: true, apiExecutionEnabled: process.env.UPDATE_MANAGER_COMMERCIAL_API_LIVE === '1' });
    const address = server.address();
    if (!address || typeof address === 'string' || address.address !== '127.0.0.1' || !Number.isInteger(address.port) || address.port < 1 || address.port > 65535) throw Error('LISTENER_INVALID');
    const origin = `http://127.0.0.1:${address.port}`;
    const chromium = deps.chromium || require(path.join(root, 'apps/api/node_modules/playwright-core')).chromium;
    browser = await chromium.launch({ executablePath: chrome, headless: deps.headless === true, chromiumSandbox: true, ignoreDefaultArgs: ['--disable-client-side-phishing-detection', '--disable-component-update', '--disable-background-networking'] });
    const context = await browser.newContext({ httpCredentials: { username: 'operator', password: credential, origin }, serviceWorkers: 'block' });
    await context.route('**/*', route => {
      try {
        const url = new URL(route.request().url());
        const localDashboard = url.origin === origin;
        const oauthCallback = url.origin === 'http://127.0.0.1:43187' && url.pathname === '/oauth/callback';
        return !url.username && !url.password && (url.protocol === 'https:' || localDashboard || oauthCallback) ? route.fallback() : route.abort();
      } catch { return route.abort(); }
    });
    const page = await context.newPage();
    // Without a listener Playwright silently cancels window.confirm(). Keep
    // the native dialog open for the operator; never accept it automatically.
    page.on('dialog', () => {});
    const closed = new Promise(resolve => {
      page.once('close', resolve);
      browser.once('disconnected', resolve);
      server.once('close', resolve);
    });
    const response = await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    if (!response || response.status() !== 200) throw Error('LOCAL_LOGIN_FAILED');
    await closed;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (userLock) await new Promise(resolve => { try { userLock.close(resolve); } catch { resolve(); } });
    await (deps.shutdown || shutdown)(server, lock);
  }
}

function showStartupError() {
  // The text is fixed; exception messages and credentials never enter the UI.
  const script = "Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.MessageBox]::Show('Update Manager nu a putut porni. Verifica daca este deja deschis si incearca din nou.', 'Update Manager', 'OK', 'Error')";
  spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, stdio: 'ignore' });
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (!args.length || args.length === 1 && args[0] === '--candidate-bundle') {
    const packaged = args.length === 1;
    const candidateEntry = path.join(root, 'apps/api/dist/update-manager/browser-dashboard.js');
    runGraphical(packaged ? { buildDashboard: () => candidateEntry } : {}).catch(() => {
      showStartupError(); process.exitCode = 1;
    });
  } else process.exitCode = 1;
}
module.exports = { runGraphical };
