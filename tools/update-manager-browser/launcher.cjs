'use strict';
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const chrome = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google/Chrome/Application/chrome.exe');
function checkChrome(exists = fs.existsSync) { if (!exists(chrome)) throw new Error('CHROME_NOT_FOUND'); }
function waitForBrowser(browser, delay = 1500) {
  return new Promise((resolve, reject) => {
    let timer;
    const finish = error => { clearTimeout(timer); browser.removeListener('error', onError); browser.removeListener('exit', onExit); error ? reject(error) : resolve(); };
    const onError = () => finish(new Error('CHROME_START_FAILED'));
    const onExit = code => finish(code === 0 ? null : new Error('CHROME_START_FAILED'));
    browser.once('error', onError); browser.once('exit', onExit); timer = setTimeout(() => finish(), delay);
  });
}

function acquireLock(lockPath) {
  return new Promise((resolve, reject) => {
    const lock = net.createServer(socket => socket.destroy());
    lock.once('error', reject);
    lock.listen(lockPath, () => { lock.removeListener('error', reject); resolve(lock); });
  });
}

function readPassword(input, output) {
  return new Promise((resolve, reject) => {
    if (!input.isTTY || typeof input.setRawMode !== 'function') return reject(new Error('TERMINAL_REQUIRED'));
    let password = '';
    output.write('Parola locala temporara (minimum 20 caractere), apoi Enter: ');
    input.setRawMode(true); input.setEncoding('utf8'); input.resume();
    const cleanup = () => { input.removeListener('data', onData); input.setRawMode(false); input.pause(); output.write('\n'); };
    const onData = chunk => { for (const ch of chunk) {
      if (ch === '\u0003') { cleanup(); password = ''; reject(new Error('CANCELLED')); return; }
      if (ch === '\r' || ch === '\n') { cleanup(); const result = password; password = ''; return result.length >= 20 ? resolve(result) : reject(new Error('PASSWORD_TOO_SHORT')); }
      if (ch === '\u007f' || ch === '\b') password = password.slice(0, -1); else if (ch >= ' ' && password.length < 256) password += ch;
    } };
    input.on('data', onData);
  });
}

function buildDashboard(runCompiler = spawnSync) {
  const out = fs.mkdtempSync(path.join(root, 'apps/api/.browser-launch-'));
  const tsc = path.join(root, 'apps/api/node_modules/typescript/bin/tsc');
  const result = runCompiler(process.execPath, [tsc, '-p', path.join(root, 'apps/api/tsconfig.build.json'), '--outDir', out, '--incremental', 'false'], { cwd: root, stdio: 'ignore', windowsHide: true });
  if (result.error || result.status !== 0) throw new Error('BUILD_FAILED');
  return path.join(out, 'update-manager/browser-dashboard.js');
}

async function shutdown(server, lock) {
  if (server?.listening) { server.closeAllConnections?.(); await new Promise(resolve => server.close(resolve)); }
  await new Promise(resolve => lock.close(resolve));
}

async function main() {
  if (process.platform !== 'win32') throw new Error('WINDOWS_REQUIRED');
  const lockName = crypto.createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 24);
  const lock = await acquireLock(`\\\\.\\pipe\\barrelhub-browser-${lockName}`);
  let server;
  try {
    checkChrome();
    process.stderr.write('Se construieste dashboardul local...\n');
    const modulePath = buildDashboard();
    let pass = await readPassword(process.stdin, process.stderr);
    const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
    try { server = await require(modulePath).startBrowserDashboard(pass, html); } finally { pass = ''; }
    const addr = server.address();
    if (!addr || typeof addr === 'string' || addr.address !== '127.0.0.1') throw new Error('LISTENER_INVALID');
    const url = `http://127.0.0.1:${addr.port}/`;
    const browser = spawn(chrome, [url], { detached: true, stdio: 'ignore', windowsHide: false });
    await waitForBrowser(browser);
    browser.unref();
    process.stderr.write(`Dashboard: ${url}\nUtilizator: operator. Ctrl+C opreste serverul.\n`);
    await new Promise(resolve => { process.once('SIGINT', resolve); process.once('SIGTERM', resolve); server.once('close', resolve); });
  } finally {
    await shutdown(server, lock);
  }
}
if (require.main === module) main().catch(error => {
  const codes = { EADDRINUSE: 'Dashboardul este deja pornit prin lansator.', CHROME_NOT_FOUND: 'Google Chrome nu a fost gasit.', CHROME_START_FAILED: 'Chrome nu a putut fi pornit.', BUILD_FAILED: 'Build-ul a esuat.', PASSWORD_TOO_SHORT: 'Parola este prea scurta.', TERMINAL_REQUIRED: 'Este necesar un terminal interactiv.', CANCELLED: 'Pornire anulata.' };
  process.stderr.write((codes[error.code] || codes[error.message] || 'Pornirea dashboardului a esuat.') + '\n'); process.exitCode = 1;
});
module.exports = { acquireLock, readPassword, buildDashboard, checkChrome, waitForBrowser, shutdown };
