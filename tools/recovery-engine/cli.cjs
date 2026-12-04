"use strict";

const fs = require("node:fs");
const R = require("./lab.cjs");
const { createFixture } = require("./seed.cjs");
const { profileFor, releaseModule } = require("./profiles.cjs");
const { run, report, errorCode } = require("./engine.cjs");
const { check } = require("./local-files.cjs");

function readStdin(limit) {
  const bytes = Buffer.alloc(limit + 1);
  try {
    let count = 0, read = 0;
    do {
      check(count < bytes.length, "LAB_STDIN_LIMIT");
      read = fs.readSync(0, bytes, count, bytes.length - count);
      count += read;
    } while (read);
    check(count <= limit, "LAB_STDIN_LIMIT");
    try { return JSON.parse(bytes.toString("utf8", 0, count)); }
    catch { throw Error("LAB_STDIN_INVALID_JSON"); }
  } finally { bytes.fill(0); }
}

async function main([command, ...args]) {
  if (args.length === 0 && (command === "drive-connect-devtest" || command === "drive-check-devtest")) {
    const { createWindowsDevtestDriveRecoveryVault } = releaseModule("windows-credential-vault");
    const { createSavedDevtestDriveCopy } = require("./drive-copy.cjs");
    const vault = createWindowsDevtestDriveRecoveryVault();
    if (command === "drive-connect-devtest") {
      const { requestWindowsDevtestDriveGrant } = releaseModule("windows-devtest-prompt");
      await createSavedDevtestDriveCopy({ vault, grantInput: await requestWindowsDevtestDriveGrant() });
    } else await (await createSavedDevtestDriveCopy({ vault })).checkFolder();
    return report("PASS", [{ id: "drive-folder-access", status: "PASS" }]);
  }
  if (command === "prepare" && args.length === 0)
    return report("PASS", [{ id: "prepare", status: "PASS", proof: await R.prepare() }]);
  if (command === "seed" && args.length === 1 && ["22", "23"].includes(args[0]))
    return report("PASS", [{ id: "seed", status: "PASS", proof: await createFixture(R.open(), Number(args[0])) }]);
  if (command === "profile" && args.length === 1)
    return report("PASS", [{ id: "profile", status: "PASS", proof: profileFor(args[0]) }]);
  if (command === "release-digest" && args.length === 0) {
    const { isReleaseManifest, releaseDigest } = releaseModule("release-manifest");
    const manifest = readStdin(1_048_576);
    check(isReleaseManifest(manifest), "LAB_RELEASE_MANIFEST");
    return report("PASS", [{ id: "release-manifest", status: "PASS", proof: { releaseDigest: releaseDigest(manifest) } }]);
  }
  const [id, profile, schema, purpose, releaseDigest] = args;
  check((command === "run" || command === "evidence") && [4, 5].includes(args.length) &&
    ["22", "23"].includes(schema), "LAB_CLI_USAGE");
  const input = { id, profile, version: Number(schema), purpose, releaseDigest };
  if (command === "run") return run(input, readStdin(4096));
  const packet = readStdin(1_048_576 + 4096);
  check(packet && typeof packet === "object" && !!packet.manifest, "LAB_RELEASE_MANIFEST");
  return run(input, packet.custody, null, packet.manifest);
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(error =>
    report("BLOCKED", [{ id: "cli", status: "BLOCKED", code: errorCode(error) }])
  ).then(result => {
    process.stdout.write(JSON.stringify(result) + "\n");
    process.exitCode = result.evidenceImport?.status === "BLOCKED" ? 1 : { PASS: 0, UNKNOWN: 2, BLOCKED: 1 }[result.status];
  });
}
module.exports = { main };
