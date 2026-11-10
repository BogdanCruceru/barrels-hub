/* Test fixture only: no launcher integration, real package support, or deployment. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const [rootArg, token, operation, argument, mode] = process.argv.slice(2);
const fail = reason => { throw Error(reason); };
function rootCheck() {
  if (!rootArg || !/^[a-f0-9]{32}$/.test(token || '')) fail('INVALID_ROOT');
  const base = fs.realpathSync(os.tmpdir()), root = fs.realpathSync(rootArg);
  if (path.dirname(root).toLowerCase() !== base.toLowerCase() || !/^um-fixture-[a-zA-Z0-9]+$/.test(path.basename(root)) || fs.lstatSync(rootArg).isSymbolicLink()) fail('INVALID_ROOT');
  if (fs.readFileSync(path.join(root, 'fixture-marker.txt'), 'utf8') !== 'SYNTHETIC:' + token) fail('INVALID_ROOT');
  return root;
}
const root = rootCheck(), pointer = path.join(root, 'active.json'), lock = path.join(root, 'activation.lock');
const roles = ['host.txt', 'bridge.txt', 'ui.txt'];
const idOk = v => typeof v === 'string' && /^demo-[a-z0-9-]{1,40}$/.test(v);
const exact = (v, keys) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
function file(p) { const stat = fs.lstatSync(p); if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 4096) fail('INVALID_FILE'); return fs.readFileSync(p, 'utf8'); }
function verify(id) {
  if (!idOk(id)) fail('INVALID_PACKAGE');
  const dir = path.join(root, id); const stat = fs.lstatSync(dir); if (!stat.isDirectory() || stat.isSymbolicLink()) fail('INVALID_PACKAGE');
  if (fs.readdirSync(dir).sort().join('|') !== [...roles, 'manifest.json'].sort().join('|')) fail('INVALID_PACKAGE');
  const manifest = JSON.parse(file(path.join(dir, 'manifest.json')));
  if (!exact(manifest, ['id', 'hashes']) || manifest.id !== id || !exact(manifest.hashes, roles)) fail('INVALID_PACKAGE');
  for (const role of roles) { const text = file(path.join(dir, role)); if (!text.startsWith('SYNTHETIC:') || !/^[a-f0-9]{64}$/.test(manifest.hashes[role]) || crypto.createHash('sha256').update(text).digest('hex') !== manifest.hashes[role]) fail('INVALID_PACKAGE'); }
}
function read() {
  if (!fs.existsSync(pointer)) return { active: null, previous: null, revision: 0 };
  const state = JSON.parse(file(pointer));
  if (!exact(state, ['active','previous','revision']) || !idOk(state.active) || !(state.previous === null || idOk(state.previous)) || !Number.isSafeInteger(state.revision) || state.revision < 1) fail('INVALID_STATE');
  verify(state.active); return state;
}
// Windows may temporarily deny an atomic replacement while a concurrent reader
// has the destination open. Keep the existing lock and staged file intact;
// never fall back to a non-atomic write or retry other errors.
async function replacePointer(temp, destination) {
  const limit = 20;
  for (let attempt = 0; ; attempt++) {
    try { fs.renameSync(temp, destination); return; }
    catch (error) {
      if (process.platform !== 'win32' || error?.code !== 'EPERM' || error?.syscall !== 'rename' || attempt + 1 >= limit) throw error;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  }
}
async function main() {
  if (operation === 'read') { console.log(JSON.stringify(read())); return; }
  if (operation === 'recover') {
    const prior = file(lock); if (!/^SYNTHETIC:[0-9]+:[a-f0-9]{32}$/.test(prior)) fail('INVALID_LOCK');
    const pid = Number(prior.split(':')[1]); if (!Number.isSafeInteger(pid) || pid <= 0 || pid === process.pid) fail('INVALID_LOCK');
    try { process.kill(pid, 0); fail('LOCK_OWNER_ALIVE'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    read(); if (file(lock) !== prior) fail('LOCK_CHANGED'); fs.unlinkSync(lock); console.log('RECOVERED'); return;
  }
  if (!['activate', 'rollback'].includes(operation)) fail('INVALID_OPERATION');
  const lockToken = crypto.randomBytes(16).toString('hex'); const fd = fs.openSync(lock, 'wx');
  let temp = null;
  try {
    fs.writeFileSync(fd, `SYNTHETIC:${process.pid}:${lockToken}`); fs.fsyncSync(fd);
    const state = read(), target = operation === 'rollback' ? state.previous : argument;
    if (!target || target === state.active) fail('INVALID_TARGET'); verify(target);
    if (mode === 'pause') { console.log('LOCKED'); await new Promise(resolve => process.stdin.once('data', resolve)); }
    verify(target);
    temp = path.join(root, 'state-stage-' + crypto.randomBytes(12).toString('hex') + '.json');
    const out = fs.openSync(temp, 'wx'); try { fs.writeFileSync(out, JSON.stringify({active:target,previous:state.active,revision:state.revision+1})); fs.fsyncSync(out); } finally { fs.closeSync(out); }
    if (mode === 'crash-before-rename') process.exit(86);
    await replacePointer(temp, pointer); temp = null;
    if (mode === 'crash-after-rename') process.exit(87);
    console.log('ACTIVATED');
  } finally {
    if (temp && fs.existsSync(temp)) fs.unlinkSync(temp);
    fs.closeSync(fd);
    if (fs.existsSync(lock) && file(lock) === `SYNTHETIC:${process.pid}:${lockToken}`) fs.unlinkSync(lock);
  }
}
main().catch(error => {
  // Only fixed error categories from the synthetic fixture are emitted.
  const code = ['EPERM','EACCES','EBUSY','ENOENT','EEXIST','EINVAL','EIO'].includes(error?.code) ? error.code : 'UNKNOWN';
  const syscall = ['open','rename','lstat','unlink','read','write'].includes(error?.syscall) ? error.syscall : 'UNKNOWN';
  const reason = ['INVALID_ROOT','INVALID_FILE','INVALID_PACKAGE','INVALID_STATE','INVALID_TARGET','INVALID_OPERATION','INVALID_LOCK','LOCK_OWNER_ALIVE','LOCK_CHANGED'].includes(error?.message) ? error.message : 'UNKNOWN';
  console.error(`SYNTHETIC_OPERATION_FAILED:${code}:${syscall}:${reason}`); process.exitCode = 1;
});
