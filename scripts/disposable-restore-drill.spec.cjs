const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { localDockerEndpoint, createLocalDocker, dockerCommand, sanitize, errorReport,
  assertOutsideRepository, createOwnedTemp, withCleanup, waitForPostgres } = require('./disposable-restore-drill.cjs');

const localPipe = 'npipe:////./pipe/dockerDesktopLinuxEngine'; // Actual development Docker Desktop context.
for (const server of ['remote-host.invalid', 'hostname', '127.0.0.1', '[::1]', '.evil', '..']) {
  test(`rejects named-pipe server ${server} before any engine command`, () => {
    const endpoint = `npipe:////${server}/pipe/docker_engine`;
    let calls = 0;
    const execute = (_exe, args) => {
      calls++;
      assert.deepEqual(args.slice(0, 2), ['context', 'inspect']);
      return {status:0, stdout:JSON.stringify(endpoint), stderr:''};
    };
    assert.throws(() => createLocalDocker({DOCKER_CONTEXT:'test'}, execute, 'win32'), /local/);
    assert.equal(calls, 1); // Metadata only, not even image inspect/run.
  });
}
for (const endpoint of [String.raw`npipe:\\remote-host.invalid\pipe\docker_engine`,
  'npipe://remote-host.invalid/pipe/docker_engine', 'tcp://127.0.0.1:2375',
  'ssh://remote.invalid', 'http://remote.invalid', 'https://remote.invalid',
  'npipe:////%2e/pipe/docker_engine', 'npipe:////./pipe/../remote', 'npipe:////./pipe/docker_engine?host=remote']) {
  test(`rejects unsafe endpoint ${endpoint}`, () => assert.throws(() => localDockerEndpoint(endpoint, 'win32')));
}
test('accepts actual local Desktop pipe, alternate local pipe and normalized local UNC', () => {
  assert.equal(localDockerEndpoint(localPipe, 'win32'), localPipe);
  assert.equal(localDockerEndpoint('npipe:////./pipe/docker_engine', 'win32'), 'npipe:////./pipe/docker_engine');
  assert.equal(localDockerEndpoint(String.raw`npipe:\\.\pipe\dockerDesktopLinuxEngine`, 'win32'), localPipe);
});
test('Unix support requires hostless absolute path and a filesystem socket', () => {
  const realpath = (p) => p;
  assert.equal(localDockerEndpoint('unix:///var/run/docker.sock', 'linux', () => ({isSocket:()=>true}), realpath), 'unix:///var/run/docker.sock');
  assert.throws(() => localDockerEndpoint('unix:///tmp/regular-file', 'linux', () => ({isSocket:()=>false}), realpath));
  for (const endpoint of ['unix://remote/path', 'unix:////remote/path', 'unix:relative', localPipe]) {
    assert.throws(() => localDockerEndpoint(endpoint, 'linux', () => ({isSocket:()=>true}), realpath));
  }
});
test('DOCKER_HOST rejected even with DOCKER_CONTEXT and before discovery', () => {
  assert.throws(() => createLocalDocker({DOCKER_HOST:'tcp://remote:2375',DOCKER_CONTEXT:'local'}, () => assert.fail('Must not execute')), /override prohibited/);
});
test('context/env changes cannot redirect pinned engine calls including cleanup', () => {
  const env = {DOCKER_CONTEXT:'desktop-linux',DOCKER_TLS_VERIFY:'1',DOCKER_CERT_PATH:'unused',PATH:'unchanged'};
  const seen = [];
  const execute = (_exe, args, options) => {
    seen.push({args, env:options.env});
    return {status:0, stdout: args[0] === 'context' ? JSON.stringify(localPipe) : 'ok', stderr:''};
  };
  const docker = createLocalDocker(env, execute, 'win32');
  assert.deepEqual(seen[0].args, ['context','inspect','desktop-linux','--format','{{json .Endpoints.docker.Host}}']);
  env.DOCKER_CONTEXT = 'remote'; env.DOCKER_HOST = 'tcp://remote:2375';
  for (const action of ['image','run','inspect','exec','cp','stop','rm']) docker.run('test', action, 'owned', 'pg_dump');
  for (const call of seen.slice(1)) {
    assert.deepEqual(call.args.slice(0,2), ['--host',localPipe]);
    assert.equal(call.env.DOCKER_HOST, undefined);
    assert.equal(call.env.DOCKER_CONTEXT, undefined);
    assert.equal(call.env.DOCKER_TLS_VERIFY, undefined);
    assert.equal(call.env.DOCKER_CERT_PATH, undefined);
  }
  assert.throws(() => docker.run('test','--context','remote','run'), /Unexpected Docker action/);
});
test('current context discovery is explicit, and metadata warnings fail closed', () => {
  const calls = [];
  const execute = (_exe, args) => {
    calls.push(args);
    return {status:0, stdout:args[1] === 'show' ? 'desktop-linux' : JSON.stringify(localPipe), stderr:''};
  };
  assert.equal(createLocalDocker({}, execute, 'win32').endpoint, localPipe);
  assert.deepEqual(calls[1].slice(0,3), ['context','inspect','desktop-linux']);
  assert.throws(() => createLocalDocker({}, () => ({status:0,stdout:'default',stderr:'WARNING: Error loading config file'}), 'win32'), /context show failed/);
});

test('A: operation and cleanup successful', async () => {
  assert.equal(await withCleanup(async()=>42, async()=>[]), 42);
});
test('B: primary failure remains identical after successful cleanup', async () => {
  const primary = new Error('simulated pg_restore failed');
  let cleaned = false;
  await assert.rejects(withCleanup(async()=>{throw primary;}, async()=>{cleaned=true;return [];}), (error)=>error === primary);
  assert.equal(cleaned,true);
});
test('C: cleanup failure reported after successful operation', async () => {
  const cleanup = new Error('simulated stop failed');
  await assert.rejects(withCleanup(async()=>42, async()=>[cleanup]), (error) => {
    assert.deepEqual(error.errors,[cleanup]); assert.equal(error.cause,undefined); return true;
  });
});
test('D: primary + multiple cleanup failures remain separately visible with primary cause', async () => {
  const primary = new Error('simulated restore failed');
  const cleanup = [new Error('simulated container cleanup failed'),new Error('simulated directory cleanup failed')];
  await assert.rejects(withCleanup(async()=>{throw primary;}, async()=>cleanup), (error) => {
    assert.equal(error.cause,primary);
    assert.deepEqual(error.errors,[primary,...cleanup]);
    const report = JSON.stringify(errorReport(error));
    for (const failure of [primary,...cleanup]) assert.ok(report.includes(failure.message));
    return true;
  });
});
test('unexpected throw in cleanup also preserves primary cause', async () => {
  const primary = new Error('primary'); const cleanup = new Error('cleanup');
  await assert.rejects(withCleanup(async()=>{throw primary;}, async()=>{throw cleanup;}), (error)=>error.cause===primary && error.errors[1]===cleanup);
});
test('subprocess diagnostics identify stage/action/exit without exposing raw arguments/output', () => {
  const secret = 'synthetic-sensitive-value';
  assert.throws(() => dockerCommand(['exec','id','pg_restore','--password='+secret], {}, 'restore', 'exec pg_restore', () => ({
    status:1,signal:null,stdout:`token=${secret}`,stderr:`pg_restore: error: connection refused postgresql://name:${secret}@host/db\n${secret}`
  })), (error) => {
    assert.equal(error.diagnostic.exit,1);
    assert.equal(error.diagnostic.stage,'restore');
    assert.equal(error.diagnostic.action,'exec pg_restore');
    assert.ok(error.diagnostic.stderr.categories.includes('connection refused'));
    const report = JSON.stringify(errorReport(error));
    assert.equal(report.includes(secret),false); assert.equal(report.includes('postgresql://'),false); return true;
  });
  const redacted = sanitize('postgresql://u:p@host/db token="a b" Bearer abc private-value', {JWT_SECRET:'private-value'});
  for (const value of ['u:p','a b','abc','private-value']) assert.equal(redacted.includes(value),false);
});

for (const candidate of ['C:\\Dev\\barrels-hub', 'C:\\Dev\\barrels-hub\\tmp\\owned', 'c:\\DEV\\BARRELS-HUB\\tmp']) {
  test(`rejects inside-repository temp ${candidate}`, () => assert.throws(() => assertOutsideRepository('C:\\Dev\\barrels-hub',candidate,path.win32)));
}
for (const candidate of ['C:\\Dev\\barrels-hub-temp\\owned','C:\\Users\\test\\AppData\\Local\\Temp\\owned','D:\\Temp\\owned']) {
  test(`accepts truly outside-repository temp ${candidate}`, () => assert.doesNotThrow(() => assertOutsideRepository('C:\\Dev\\barrels-hub',candidate,path.win32)));
}
test('real temp canonicalization rejects a reparse parent pointing into repo; cleans only owned dirs', () => {
  // Empty filesystem fixtures only, outside real Git; no Docker, DB or dump artifacts.
  const fixture = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(),'barrels-guard-test-')));
  const repo = path.join(fixture,'repo'); const outside = path.join(fixture,'repo-other'); const link = path.join(fixture,'link');
  fs.mkdirSync(repo); fs.mkdirSync(outside);
  try {
    fs.symlinkSync(repo,link,process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => createOwnedTemp(repo,link), /outside/);
    assert.deepEqual(fs.readdirSync(repo),[]);
    const owned = createOwnedTemp(repo,outside);
    owned.validate(); assert.equal(fs.readdirSync(owned.path).length,0);
    owned.remove(); assert.equal(fs.existsSync(owned.path),false);
    assert.equal(fs.existsSync(outside),true); assert.equal(fs.existsSync(repo),true);
  } finally {
    // Exact unique fixture; unlink junction without recursing into target.
    if (fs.existsSync(link)) fs.unlinkSync(link);
    fs.rmdirSync(outside); fs.rmdirSync(repo); fs.rmdirSync(fixture);
  }
});

function commandFailure(exit, stderr = '', extra = {}) {
  try {
    dockerCommand(['exec','owned','psql'], {}, 'readiness test', 'exec psql',
      () => ({status:exit,stdout:'',stderr,...extra}));
  } catch (error) { return error; }
  assert.fail('Failure fixture must throw');
}
function clockOptions(run) {
  let elapsed = 0;
  const waits = [];
  return { waits, options: {run, now:()=>elapsed, wait:async(ms)=>{waits.push(ms);elapsed+=ms;}, timeoutMs:500,intervalMs:200} };
}
test('startup diagnostics retain PostgreSQL FATAL/shutdown category without secrets', () => {
  const error = commandFailure(2, 'psql: error: connection to server on socket "private-path" failed: FATAL: the database system is shutting down\n'+
    'postgresql://private-user:synthetic-password@host/db\ntoken=synthetic-token\nsynthetic-unlabelled-secret');
  assert.deepEqual(error.diagnostic.stderr.severities,['FATAL']);
  assert.ok(error.diagnostic.stderr.categories.includes('the database system is shutting down'));
  assert.ok(error.diagnostic.stderr.categories.includes('connection to server'));
  const output = JSON.stringify(errorReport(error));
  for (const value of ['private-path','private-user','synthetic-password','synthetic-token','synthetic-unlabelled-secret']) {
    assert.equal(output.includes(value),false);
  }
});
test('readiness timeout is bounded and retains the last connection diagnostic', async () => {
  let probes=0;
  const clock=clockOptions((timeout,...args)=>{
    assert.ok(timeout > 0 && timeout <= 500);
    assert.equal(args[2],'pg_isready'); probes++;
    throw commandFailure(2,'127.0.0.1:5432 - no response');
  });
  await assert.rejects(waitForPostgres({id:'owned',db:'bh103_restore_target_test'},clock.options),(error)=>{
    assert.match(error.message,/readiness timed out/);
    assert.equal(error.cause.diagnostic.exit,2);
    assert.match(JSON.stringify(errorReport(error)),/no response/);
    return true;
  });
  assert.equal(probes,3); assert.deepEqual(clock.waits,[200,200,100]);
});
test('database probe proves connection to exact DB/user, not merely pg_isready status', async () => {
  const calls=[];
  const clock=clockOptions((_timeout,...args)=>{
    calls.push(args);
    if(args[2]==='pg_isready')return '127.0.0.1:5432 - accepting connections';
    assert.equal(args[args.indexOf('-h')+1],'127.0.0.1');
    assert.equal(args[args.indexOf('-p')+1],'5432');
    assert.equal(args[args.indexOf('-U')+1],'postgres');
    assert.equal(args[args.indexOf('-d')+1],'bh103_restore_target_test');
    assert.ok(args.includes('--no-password')); assert.ok(args.includes('-X'));
    assert.equal(args.at(-1),'SELECT 1');
    throw commandFailure(2,'psql: error: FATAL: database "bh103_restore_target_test" does not exist');
  });
  await assert.rejects(waitForPostgres({id:'owned',db:'bh103_restore_target_test'},clock.options));
  assert.equal(calls.length,2); assert.deepEqual(clock.waits,[]);
});
test('only transient startup connection failure can retry SELECT 1', async () => {
  let connections=0;
  const clock=clockOptions((_timeout,...args)=>{
    if(args[2]==='pg_isready')return 'accepting connections';
    connections++;
    if(connections===1)throw commandFailure(2,'psql: error: FATAL: the database system is starting up');
    return '1';
  });
  await waitForPostgres({id:'owned',db:'bh103_restore_source_test'},clock.options);
  assert.equal(connections,2);assert.deepEqual(clock.waits,[200]);
});
for(const failure of [commandFailure(3,'invalid pg_isready parameter'), commandFailure(125,'Docker exec failed'),
  commandFailure(1,'Error response from daemon'),
  commandFailure(null,'',{signal:'SIGTERM'}),commandFailure(2,'FATAL: password authentication failed')]) {
  test(`non-readiness failure is not retried: exit ${failure.diagnostic.exit}, signal ${failure.diagnostic.signal}`, async()=>{
    let calls=0;
    const clock=clockOptions(()=>{calls++;throw failure;});
    await assert.rejects(waitForPostgres({id:'owned',db:'test'},clock.options),(error)=>error===failure);
    assert.equal(calls,1);assert.deepEqual(clock.waits,[]);
  });
}
test('SQL error in connection check is not retried',async()=>{
  let calls=0;
  const failure=commandFailure(3,'ERROR: syntax error');
  const clock=clockOptions((_timeout,...args)=>{calls++;if(args[2]==='pg_isready')return 'accepting';throw failure;});
  await assert.rejects(waitForPostgres({id:'owned',db:'test'},clock.options),(error)=>error===failure);
  assert.equal(calls,2);assert.deepEqual(clock.waits,[]);
});
test('Docker child timeout is capped by remaining readiness budget',()=>{
  const timeouts=[];
  const docker=createLocalDocker({DOCKER_CONTEXT:'desktop-linux'},(_exe,args,options)=>{
    timeouts.push(options.timeout);
    return {status:0,stdout:args[0]==='context'?JSON.stringify(localPipe):'ok',stderr:''};
  },'win32');
  docker.runWithin('readiness',123,'exec','owned','pg_isready');
  assert.equal(timeouts.at(-1),123);
});

// Exercise the ACTUAL provision function, not a duplicated provisioning model.
// Export access exists only in this in-memory module; no real Docker/DB is used.
function provisioningFixture(failRoles = false) {
  const Module=require('node:module');
  const filename=path.join(__dirname,'disposable-restore-drill.cjs');
  const compiled=new Module(filename,module);compiled.filename=filename;compiled.paths=module.paths;
  compiled._compile(fs.readFileSync(filename,'utf8')+
    '\nmodule.exports.probe={provision,runId,setDocker:(d)=>{localDocker=d;}};',filename);
  const probe=compiled.exports.probe,id='b'.repeat(64),queries=[];
  let phase='temporary socket server',database,readyCalls=0;
  const execute=(...args)=>{
    if(args[0]==='run'){database=args[args.indexOf('-e')+3].split('=')[1];return id;}
    if(args[0]==='inspect')return JSON.stringify([{Config:{Labels:{'barrels.restore-drill':probe.runId}},
      NetworkSettings:{Ports:{'5432/tcp':[{HostIp:'127.0.0.1',HostPort:'54321'}]}}}]);
    if(args[0]==='exec'&&args[2]==='pg_isready'){
      readyCalls++;
      if(!args.includes('-h')){phase='shutting down';return 'socket accepting connections';} // OLD BUG
      assert.equal(args[args.indexOf('-h')+1],'127.0.0.1');
      if(phase==='temporary socket server'){phase='shutting down';throw commandFailure(2,'no response');}
      if(phase==='shutting down'){phase='final TCP server';throw commandFailure(1,'rejecting connections');}
      return 'TCP accepting connections';
    }
    if(args[0]==='exec'&&args[2]==='psql'){
      if(phase!=='final TCP server')throw commandFailure(2,'FATAL: the database system is shutting down');
      assert.equal(args[args.indexOf('-h')+1],'127.0.0.1');
      assert.equal(args[args.indexOf('-d')+1],database);
      const query=args.at(-1);queries.push(query);
      if(query==='SELECT 1')return '1';
      if(query.includes('current_setting'))return 'on';
      if(query.includes('pg_tables'))return '0';
      if(query.startsWith('CREATE ROLE')){if(failRoles)throw commandFailure(3,'ERROR: role already exists');return 'CREATE ROLE';}
    }
    assert.fail('Unexpected diagnostic fixture command');
  };
  probe.setDocker({run:(_stage,...args)=>execute(...args),runWithin:(_stage,_timeout,...args)=>execute(...args)});
  return {provision:probe.provision,queries,getReadyCalls:()=>readyCalls};
}
for(const suffix of ['source','target']) {
  test(`actual ${suffix} provisioning excludes temporary socket acceptance and waits for final authenticated server`,async()=>{
    const fixture=provisioningFixture();
    await fixture.provision(suffix);
    assert.equal(fixture.getReadyCalls(),3);
    assert.equal(fixture.queries[0],'SELECT 1');
    assert.equal(fixture.queries.length,4);
    assert.equal(fixture.queries.filter(q=>q.startsWith('CREATE ROLE')).length,1);
  });
}
test('actual provisioning SQL failure is attempted exactly once, never retried',async()=>{
  const fixture=provisioningFixture(true);
  await assert.rejects(fixture.provision('target'),(error)=>error.diagnostic.exit===3);
  assert.equal(fixture.queries.filter(q=>q.startsWith('CREATE ROLE')).length,1);
});
