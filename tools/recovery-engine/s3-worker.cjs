"use strict";

const fs = require("node:fs");
const { createRequire } = require("node:module");
const app = createRequire("/app/apps/api/package.json");
const { objectsClient } = require("./helpers/s3.cjs");

async function main() {
  const request = JSON.parse(fs.readFileSync(0, "utf8"));
  const client = objectsClient(app("@aws-sdk/client-s3"), request.config);
  try {
    let output;
    switch (request.action) {
      case "private": await client.verifyPrivateBucket(); break;
      case "create": await client.createPrivate(); break;
      case "list": output = await client.list(); break;
      case "put": await client.put(request.item, Buffer.from(request.bytes, "base64")); break;
      case "readback": output = await client.readback(request.inventory); break;
      case "capture": {
        const files = {};
        const inventory = await client.capture(request.plan, (item, bytes) => {
          files[item.file] = bytes.toString("base64");
        });
        output = { inventory, files };
        break;
      }
      default: throw Error("LAB_STORAGE_ACTION");
    }
    process.stdout.write(JSON.stringify({ value: output ?? null }));
  } finally { client.destroy(); }
}
main().catch(error => {
  const reason = /^[A-Z_0-9]{2,64}$/.test(error.message) ? error.message :
    error?.$metadata?.httpStatusCode === 404 ? "LAB_BUCKET_OR_OBJECT_MISSING" : "LAB_STORAGE_OPERATION";
  process.stdout.write(JSON.stringify({ error: reason }));
  process.exitCode = 1;
});
