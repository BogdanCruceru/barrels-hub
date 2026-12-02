"use strict";

const { startCatalogPreview } = require("./catalog-preview.cjs");
let server;
process.once("message", async ({ scenario, journalPath, activeCandidateDeploymentId }) => {
  try {
    ({ server } = await startCatalogPreview(scenario, {
      journalPath, activeCandidateDeploymentId,
      onFakeDispatch: fixture => process.send({ type: "dispatch", ...fixture }),
    }, "synthetic-restart-test-password"));
    process.send({ type: "ready", pid: process.pid, port: server.address().port });
    process.once("message", () => server.close(() => process.disconnect()));
  } catch {
    process.send({ type: "failed" });
    process.disconnect();
    process.exitCode = 1;
  }
});
