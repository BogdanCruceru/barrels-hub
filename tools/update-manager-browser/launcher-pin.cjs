'use strict';
// Candidate launcher: the previously accepted password launcher remains unchanged.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { acquireLock, buildDashboard, checkChrome, waitForBrowser, shutdown } = require('./launcher.cjs');
const root = path.resolve(__dirname, '../..');
function generatePin(randomInt = crypto.randomInt) { return String(randomInt(0, 10000)).padStart(4, '0'); }
async function main() {
  if (process.platform !== 'win32' || !process.stderr.isTTY) throw Error('INTERACTIVE_TERMINAL_REQUIRED');
  const lockName = crypto.createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 24);
  const lock = await acquireLock(`\\\\.\\pipe\\barrelhub-browser-${lockName}`);
  let server;
  try {
    checkChrome();
    process.stderr.write('Se construieste dashboardul local...\n');
    const modulePath = buildDashboard();
    let pin = generatePin();
    const expiresAt = Date.now() + 120000;
    try {
      server = await require(modulePath).startBrowserDashboard(pin, fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8'), { expiresAt });
      process.stderr.write(`PIN temporar (valid maximum 2 minute): ${pin}\n`);
    } finally { pin = ''; }
    const address = server.address();
    if (!address || typeof address === 'string' || address.address !== '127.0.0.1') throw Error('LISTENER_INVALID');
    const url = `http://127.0.0.1:${address.port}/`;
    const executable = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google/Chrome/Application/chrome.exe');
    const browser = spawn(executable, [url], { detached: true, stdio: 'ignore' });
    await waitForBrowser(browser); browser.unref();
    process.stderr.write(`Dashboard: ${url}\nAutentifica-te ca operator. Ctrl+C opreste serverul.\n`);
    await new Promise(resolve => { process.once('SIGINT', resolve); process.once('SIGTERM', resolve); server.once('close', resolve); });
  } finally { await shutdown(server, lock); }
}
if (require.main === module) main().catch(() => { process.stderr.write('Pornirea dashboardului PIN a esuat sau o alta instanta este deja deschisa.\n'); process.exitCode = 1; });
module.exports = { generatePin };
