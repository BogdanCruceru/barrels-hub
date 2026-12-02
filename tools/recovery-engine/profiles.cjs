"use strict";

const { check } = require("./local-files.cjs");

const profiles = Object.freeze({
  "development-test": { folder: "Report & Track Development Test Backups", policy: "DEVELOPMENT_TEST" },
  commercial: { folder: "Report & Track Commercial Backups", policy: "COMMERCIAL" },
  "client-production": { folder: "Report & Track Client Production Backups", policy: "CLIENT_PRODUCTION" },
});

function releaseModule(name) {
  try { return require("../../apps/api/dist/update-manager/" + name + ".js"); }
  catch (error) {
    if (error.code === "MODULE_NOT_FOUND") throw Error("LAB_BUILD_API_FIRST");
    throw error;
  }
}
function profileFor(id) {
  check(Object.hasOwn(profiles, id), "LAB_INSTANCE_NOT_APPROVED");
  const approved = releaseModule("release-operational-evidence").approvedReleaseTarget(id);
  check(approved?.id === id, "LAB_INSTANCE_NOT_APPROVED");
  return { id, ...profiles[id], isolation: "SYNTHETIC_LAB", destination: "RESOLUTION_ONLY",
    protectedPolicy: "PROTECTED_CHECKPOINT_V1", periodicPolicy: "OBSERVED_WINDOW" };
}

module.exports = { profileFor, releaseModule };
