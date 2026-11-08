/** Separate browser candidate: synthetic fixtures only; no provider access. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createLocalStatusServer } from "./local-status-server";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import type { readRailwayStatus } from "./railway-read-only";
import { createBrowserOAuth } from "./browser-oauth";

const fixtureReader: typeof readRailwayStatus = async input => {
  const id = typeof input === "object" && input !== null && "instanceId" in input ? input.instanceId : null;
  const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === id);
  if (!target) throw new Error("UNKNOWN_TARGET");
  const observedAt = new Date().toISOString();
  const role = (letter: string) => ({ serviceId: "synthetic-service", active: null, latest: { id: "synthetic-deployment", state: "SUCCESS", createdAt: observedAt, sha: letter.repeat(40) } });
  return { instanceId: target.id, status: "UNKNOWN", authorizedToDeploy: false, source: "SIMULATED_UNVERIFIED", observedAt, reasons: [], services: { api: role("a"), web: role("b") } };
};

/** Fixed local-only reader; no injected provider or configurable listener address. */
export function createBrowserDashboard(passphrase: string, html: string, pin?: { expiresAt: number }) {
  return createLocalStatusServer(passphrase, html, fixtureReader, createBrowserOAuth(), pin);
}
export async function startBrowserDashboard(passphrase: string, html: string, pin?: { expiresAt: number }) {
  const server = createBrowserDashboard(passphrase, html, pin);
  await new Promise<void>((ok, fail) => { server.once("error", fail); server.listen(0, "127.0.0.1", () => { server.removeListener("error", fail); ok(); }); });
  return server;
}

if (require.main === module) {
  if (!process.stdin.isTTY || !process.stdin.setRawMode) throw new Error("INTERACTIVE_TERMINAL_REQUIRED");
  process.stderr.write("Parolă locală temporară (minimum 20 caractere), apoi Enter: ");
  process.stdin.setRawMode(true); process.stdin.setEncoding("utf8"); process.stdin.resume(); let pass = "";
  process.stdin.on("data", (chunk: string) => {
    for (const char of chunk) {
      if (char === "\u0003") process.exit(1);
      if (char === "\r" || char === "\n") {
        process.stdin.setRawMode(false); process.stdin.pause(); process.stderr.write("\n");
        try {
          const html = readFileSync(resolve(process.cwd(), "tools/update-manager-browser/index.html"), "utf8");
          void startBrowserDashboard(pass, html).then(server => { const address = server.address(); if (address && typeof address !== "string") process.stderr.write(`Deschide http://127.0.0.1:${address.port}/ — utilizator operator. Ctrl+C oprește serverul.\n`); }).catch(() => { process.stderr.write("Pornire blocată.\n"); process.exitCode = 1; });
        } catch { process.stderr.write("Pornire blocată.\n"); process.exitCode = 1; }
        pass = ""; return;
      }
      if (char === "\u007f" || char === "\b") pass = pass.slice(0, -1); else if (char >= " " && pass.length < 256) pass += char;
    }
  });
}
