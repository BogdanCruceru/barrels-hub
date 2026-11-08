'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');
const net = require('node:net');
const { acquireLock, readPassword, buildDashboard, checkChrome, waitForBrowser, shutdown } = require('./launcher.cjs');

test('duplicate locks fail and lock can be acquired after shutdown', async () => {
  const name = `\\\\.\\pipe\\um-launcher-test-${process.pid}-${Date.now()}`;
  const first = await acquireLock(name);
  try { await assert.rejects(acquireLock(name), { code: 'EADDRINUSE' }); }
  finally { await new Promise(resolve => first.close(resolve)); }
  const again = await acquireLock(name);
  await new Promise(resolve => again.close(resolve));
});
test('another process cannot acquire the active launcher lock', async () => {
  const name = `\\\\.\\pipe\\um-launcher-process-${process.pid}-${Date.now()}`;
  const first = await acquireLock(name);
  try {
    const source = 'require(process.argv[1]).acquireLock(process.argv[2]).then(s=>s.close(()=>process.exit(2)),e=>process.exit(e.code===\"EADDRINUSE\"?0:3))';
    const child = spawn(process.execPath, ['-e', source, require.resolve('./launcher.cjs'), name], { stdio: 'ignore' });
    const exit = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); });
    assert.equal(exit, 0);
  } finally { await new Promise(resolve => first.close(resolve)); }
});
test('password is not echoed and raw mode is restored', async () => {
  const input = new EventEmitter(); input.isTTY = true; input.setRawMode = value => { input.raw = value; }; input.setEncoding = () => {}; input.resume = () => {}; input.pause = () => {};
  let output = ''; const result = readPassword(input, { write: value => { output += value; } });
  input.emit('data', 'synthetic-secret-password-123\r');
  assert.equal(await result, 'synthetic-secret-password-123'); assert.equal(input.raw, false); assert.ok(!output.includes('synthetic-secret-password-123'));
});
test('failed compiler blocks launch', () => {
  assert.throws(() => buildDashboard(() => ({ status: 1 })), /BUILD_FAILED/);
});
test('missing Chrome blocks launch', () => { assert.throws(() => checkChrome(() => false), /CHROME_NOT_FOUND/); });
test('browser launch failure is not reported as success', async () => { const child = new EventEmitter(); const result = waitForBrowser(child); child.emit('exit', 1); await assert.rejects(result, /CHROME_START_FAILED/); });
test('shutdown releases only its listener and lock', async () => {
  const name = `\\\\.\\pipe\\um-shutdown-${process.pid}-${Date.now()}`;
  const lock = await acquireLock(name);
  const server = net.createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await shutdown(server, lock);
  const nextLock = await acquireLock(name); await new Promise(resolve => nextLock.close(resolve));
  const nextServer = net.createServer(); await new Promise((resolve, reject) => { nextServer.once('error', reject); nextServer.listen(port, '127.0.0.1', resolve); });
  await new Promise(resolve => nextServer.close(resolve));
});
