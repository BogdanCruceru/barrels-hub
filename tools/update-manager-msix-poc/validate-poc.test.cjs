"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const root=__dirname;
test("source inventory and manifest references satisfy the local static checks",()=>{
  const p=spawnSync(process.execPath,[path.join(root,"validate-poc.cjs")],{encoding:"utf8",timeout:5000});
  assert.equal(p.status,0); assert.match(p.stdout,/STATIC_POC_INVENTORY_PASS/);
});
test("synthetic bridge has a fixed, non-authorizing result",()=>{
  const p=spawnSync(process.execPath,[path.join(root,"payload/bridge/synthetic-bridge.cjs")],{encoding:"utf8",timeout:5000});
  assert.equal(p.status,0); assert.equal(p.stdout,"SIMULATED_UNKNOWN\n"); assert.equal(p.stderr,"");
});
test("UI source requires synthetic non-authorizing fields",()=>{
  const ui=fs.readFileSync(path.join(root,"payload/ui/index.html"),"utf8");
  assert.match(ui,/SIMULATED DATA ONLY/); assert.match(ui,/d\.authorizedToDeploy===false/); assert.match(ui,/d\.source==='SIMULATED'/);
  assert.doesNotMatch(ui,/<form|https?:\/\/|\bfetch\s*\(/i);
});
