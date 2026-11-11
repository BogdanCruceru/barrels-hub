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

/** Read a transient secret only from the local terminal, without echo or persistence. */
function requestTerminalSecret(prompt: string, input: NodeJS.ReadStream, output: NodeJS.WriteStream, timeoutMs = 25_000, signal?: AbortSignal): Promise<string> {
  if (!input.isTTY || !input.setRawMode || !output.isTTY || input.isRaw) return Promise.reject(Error("TERMINAL_UNAVAILABLE"));
  if (signal?.aborted) return Promise.reject(Error("CREDENTIAL_CANCELLED"));
  return new Promise((resolveToken, reject) => {
    let value = "", complete = false;
    const finish = (ok: boolean, reason = "CREDENTIAL_UNAVAILABLE") => {
      if (complete) return; complete = true; clearTimeout(timer); input.removeListener("data", onData); input.removeListener("error", onError); input.removeListener("end", onError); signal?.removeEventListener("abort", onAbort);
      try { input.setRawMode(false); input.pause(); output.write("\n"); } catch { ok = false; reason = "TERMINAL_UNAVAILABLE"; }
      if (ok && value.length > 0) { const token = value; value = ""; resolveToken(token); } else { value = ""; reject(Error(reason)); }
    };
    const onError = () => finish(false, "TERMINAL_UNAVAILABLE");
    const onAbort = () => finish(false, "CREDENTIAL_CANCELLED");
    const onData = (data: Buffer | string) => { for (const ch of data.toString("utf8")) { if (ch === "\u0003" || ch === "\u001b") return finish(false, "CREDENTIAL_CANCELLED"); if (ch === "\r" || ch === "\n") return finish(true); if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1); else if (ch >= "!" && ch <= "~" && value.length < 8192) value += ch; else return finish(false); } };
    const timer = setTimeout(() => finish(false, "CREDENTIAL_TIMEOUT"), timeoutMs); timer.unref();
    try { input.setRawMode(true); output.write(prompt); input.on("data", onData); input.once("error", onError); input.once("end", onError); signal?.addEventListener("abort", onAbort, { once: true }); if (signal?.aborted) return onAbort(); input.resume(); }
    catch { finish(false, "TERMINAL_UNAVAILABLE"); }
  });
}

/** Read a project token only on the local terminal, without echo or persistence. */
export function requestDevtestProjectToken(input: NodeJS.ReadStream = process.stdin, output: NodeJS.WriteStream = process.stderr, signal?: AbortSignal): Promise<string> {
  return requestTerminalSecret("Token de proiect Railway DevTest (nu este afișat; Esc anulează): ", input, output, 120_000, signal);
}

/** The user identity in a JWT is only a hint; the target API must authenticate it. */
export async function requestDevtestApplicationSession(input: NodeJS.ReadStream = process.stdin, output: NodeJS.WriteStream = process.stderr): Promise<{ token: string; userId: string }> {
  const token = await requestTerminalSecret("Tokenul sesiunii existente a aplicației DevTest (nu este afișat; Esc anulează): ", input, output);
  try {
    if (token.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) throw Error();
    const claims: unknown = JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString("utf8"));
    if (!claims || typeof claims !== "object" || Array.isArray(claims)) throw Error();
    const value = claims as Record<string, unknown>, userId = value.userId ?? value.sub;
    if (value.userId !== undefined && value.sub !== undefined && value.userId !== value.sub || typeof userId !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(userId)) throw Error();
    return { token, userId };
  } catch { throw Error("APPLICATION_SESSION_UNAVAILABLE"); }
}

/** Live mode is explicit process opt-in; the credential is requested lazily. */
export function createBrowserDashboard(passphrase: string, html: string, pin?: { expiresAt: number }) {
  const live = process.env.UPDATE_MANAGER_DEVTEST_WEB_LIVE === "1" && !process.env.VITEST;
  return createLocalStatusServer(passphrase, html, fixtureReader, createBrowserOAuth(), pin, undefined, undefined, live ? signal => requestDevtestProjectToken(process.stdin, process.stderr, signal) : undefined, live ? { enabled: true, appSession: requestDevtestApplicationSession } : undefined);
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
  const onPassword = (chunk: string) => {
    for (const char of chunk) {
      if (char === "\u0003") process.exit(1);
      if (char === "\r" || char === "\n") {
        process.stdin.removeListener("data", onPassword); process.stdin.setRawMode(false); process.stdin.pause(); process.stderr.write("\n");
        try {
          const html = readFileSync(resolve(process.cwd(), "tools/update-manager-browser/index.html"), "utf8");
          void startBrowserDashboard(pass, html).then(server => { const address = server.address(); if (address && typeof address !== "string") process.stderr.write(`Deschide http://127.0.0.1:${address.port}/ — utilizator operator. Ctrl+C oprește serverul.\n`); }).catch(() => { process.stderr.write("Pornire blocată.\n"); process.exitCode = 1; });
        } catch { process.stderr.write("Pornire blocată.\n"); process.exitCode = 1; }
        pass = ""; return;
      }
      if (char === "\u007f" || char === "\b") pass = pass.slice(0, -1); else if (char >= " " && pass.length < 256) pass += char;
    }
  };
  process.stdin.on("data", onPassword);
}
