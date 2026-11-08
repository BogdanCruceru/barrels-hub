"use strict";
// Static/inventory checks only. This is not the Microsoft MSIX schema validator.
const fs = require("node:fs");
const path = require("node:path");
const root = __dirname;
const read = p => fs.readFileSync(path.join(root, p), "utf8");
function assert(ok, code) { if (!ok) throw new Error(code); }
const xml = read("AppxManifest.xml"), project = read("UpdateManagerPoc.csproj"), host = read("Program.cs"), bridge = read("payload/bridge/synthetic-bridge.cjs"), html = read("payload/ui/index.html");
for (const value of ["BarrelHub.UpdateManager.SyntheticPoc", "CN=UnverifiedSyntheticPoc", "Windows.FullTrustApplication", "runFullTrust", "UpdateManagerPoc.exe"]) assert(xml.includes(value), "MANIFEST_MISSING_FIELD");
assert(project.includes('../update-manager-desktop/ChildJob.cs') && host.includes('AppContext.BaseDirectory') && host.includes('synthetic-bridge.cjs'), "LAYOUT_INVALID");
assert(!/\b(?:require|import|fetch|https?|net|child_process)\s*\(/i.test(bridge) && !/railway\.app|backboard\.railway\.com|access_token|refresh_token/i.test([host, bridge, html].join('\n')), "LIVE_PROVIDER_REFERENCE");
assert(bridge.includes('SIMULATED_UNKNOWN') && html.includes('SIMULATED DATA ONLY') && html.includes('NO DEPLOYMENT EXECUTED') && host.includes('authorizedToDeploy\\\":false'), "SYNTHETIC_GATE_INVALID");
const assets = [["StoreLogo.png",50],["Square150x150Logo.png",150],["Square44x44Logo.png",44]];
for (const [name, dimension] of assets) { const data=fs.readFileSync(path.join(root,"payload/Assets",name)); assert(data.subarray(0,8).toString('hex')==='89504e470d0a1a0a' && data.readUInt32BE(16)===dimension && data.readUInt32BE(20)===dimension, "ASSET_INVALID"); assert(xml.includes('Assets\\'+name), "ASSET_REFERENCE_MISSING"); }
for (const p of ["Program.cs","UpdateManagerPoc.csproj","AppxManifest.xml","payload/ui/index.html","payload/bridge/synthetic-bridge.cjs"]) assert(!/(?:-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bgh[pousr]_[A-Za-z0-9]{30,}\b|\bsk-(?:live|proj)-[A-Za-z0-9_-]{20,}\b)/.test(read(p)), "CREDENTIAL_PATTERN");
process.stdout.write("STATIC_POC_INVENTORY_PASS\n");
