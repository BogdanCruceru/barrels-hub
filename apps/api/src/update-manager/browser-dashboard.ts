import { readCommercialIphoneConfiguration } from './railway-oauth-transport';
import { createAutomaticCommercialRuntime } from './api-maintenance-runtime';
import type { ApiSshConfiguration } from './api-process-transport';
import type { ApiRecoveryConfiguration } from './api-recovery-profile';
import { COMMERCIAL_IPHONE } from './commercial-iphone-preparation';
import { createCommercialProjectCredentialControl,requireValidCommercialProjectCredential } from './devtest-project-credential';
import { createWindowsCommercialProjectCredentialVault } from './windows-credential-vault';
import { requestWindowsCommercialCredentials,requestWindowsCommercialProjectToken } from './windows-devtest-prompt';
import { requestCommercialIphoneApplicationSession } from './https-health-collector';
import { readClientIphoneConfiguration } from "./railway-oauth-transport";
import { CLIENT_IPHONE } from "./client-iphone-policy";
import { createClientProjectCredentialControl, requireValidClientProjectCredential } from "./devtest-project-credential";
import { createWindowsClientCredentialVault, createWindowsClientProjectCredentialVault } from "./windows-credential-vault";
import { requestWindowsClientCredentials, requestWindowsClientProjectToken } from "./windows-devtest-prompt";
import { requestClientIphoneApplicationSession, revokePersistentClientApplicationSession } from "./https-health-collector";
/** Local browser dashboard; provider observations and live execution have separate gates. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createLocalStatusServer } from "./local-status-server";
import { createOperationalReleaseCatalog } from "./operational-release-catalog";
import { readLocalGitHubCatalog } from "./release-catalog-github";
import { readDevtestCatalogPilot } from "./devtest-catalog-pilot";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import type { readRailwayStatus } from "./railway-read-only";
import { createBrowserOAuth, createPersistentBrowserOAuth } from "./browser-oauth";
import { authenticateDevtestApplication, persistentDevtestApplicationSession, revokePersistentDevtestApplicationSession } from "./https-health-collector";
import { createWindowsDevtestCredentialVault, createWindowsDevtestProjectCredentialVault, createWindowsViewerCredentialVault } from "./windows-credential-vault";
import { requestWindowsDevtestCredentials, requestWindowsDevtestProjectToken } from "./windows-devtest-prompt";
import { createDevtestProjectCredentialControl, requireValidDevtestProjectCredential } from "./devtest-project-credential";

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

/** Read the existing application credentials privately, then authenticate only to fixed DevTest. */
export async function requestDevtestApplicationSession(input: NodeJS.ReadStream = process.stdin, output: NodeJS.WriteStream = process.stderr, signal?: AbortSignal, authenticate = authenticateDevtestApplication): Promise<{ token: string; userId: string; dispose?: () => Promise<boolean> }> {
  let username = "", pin = "";
  try {
    username = await requestTerminalSecret("Utilizatorul aplicației DevTest (ascuns; Esc anulează): ", input, output, 120_000, signal);
    pin = await requestTerminalSecret("PIN-ul aplicației DevTest (ascuns; Esc anulează): ", input, output, 120_000, signal);
    return await authenticate({ username, pin }, signal);
  } catch { throw Error("APPLICATION_SESSION_UNAVAILABLE"); }
  finally { username = ""; pin = ""; }
}

/** Live mode is explicit process opt-in; the credential is requested lazily. */
export type BrowserDashboardOptions = {persistentViewer?:boolean;persistentDevtestSession?:boolean;persistentDevtestProjectCredential?:boolean;
  persistentClientIphone?:boolean;persistentCommercialIphone?:boolean;persistentCommercialApi?:boolean;
  apiExecutionEnabled?:boolean;apiSsh?:ApiSshConfiguration;apiRecovery?:ApiRecoveryConfiguration};
export function createBrowserDashboard(passphrase: string, html: string, pin?: { expiresAt: number; strong?: true }, options?: BrowserDashboardOptions) {
  const live = !process.env.VITEST && (options?.persistentDevtestProjectCredential === true || process.env.UPDATE_MANAGER_DEVTEST_WEB_LIVE === "1");
  const clientCredentials = !process.env.VITEST && options?.persistentClientIphone ? createClientProjectCredentialControl(createWindowsClientProjectCredentialVault(), requestWindowsClientProjectToken) : undefined;
  const commercialCredentials=!process.env.VITEST&&(options?.persistentCommercialIphone||options?.persistentCommercialApi)?createCommercialProjectCredentialControl(createWindowsCommercialProjectCredentialVault(),requestWindowsCommercialProjectToken):undefined;
  const readCommercialConfiguration=commercialCredentials?async()=>readCommercialIphoneConfiguration(await commercialCredentials.acquireExisting().catch(()=>''),undefined,{baseline:COMMERCIAL_IPHONE.baseline,candidate:COMMERCIAL_IPHONE.candidate}):undefined;
  const readClientConfiguration = clientCredentials ? async () => { const credential = await clientCredentials.acquireExisting(); return readClientIphoneConfiguration(credential, undefined, 'project', { baseline: CLIENT_IPHONE.baseline, candidate: CLIENT_IPHONE.candidate }); } : undefined;
  const oauth = options?.persistentViewer ? createPersistentBrowserOAuth(createWindowsViewerCredentialVault(), readClientConfiguration,readCommercialConfiguration) : createBrowserOAuth(undefined, undefined, false, readClientConfiguration,readCommercialConfiguration);
  const vault = options?.persistentDevtestSession ? createWindowsDevtestCredentialVault() : undefined;
  const appSession = vault ? (signal?: AbortSignal) => persistentDevtestApplicationSession(vault, requestWindowsDevtestCredentials, signal) : (signal?: AbortSignal) => requestDevtestApplicationSession(process.stdin, process.stderr, signal);
  const projectCredentials = live && options?.persistentDevtestProjectCredential ? createDevtestProjectCredentialControl(createWindowsDevtestProjectCredentialVault(), requestWindowsDevtestProjectToken) : undefined;
  const projectProvider = projectCredentials ? projectCredentials.acquire : async (signal?: AbortSignal) => { const credential = await requestDevtestProjectToken(process.stdin, process.stderr, signal); await requireValidDevtestProjectCredential(credential, signal); return credential; };

  const client = clientCredentials ? { enabled: true, clientIphone: true as const, projectCredentials: clientCredentials, projectCredentialCheck: requireValidClientProjectCredential, revokeAppSession: () => revokePersistentClientApplicationSession(createWindowsClientCredentialVault()), appSession: (signal?: AbortSignal) => requestClientIphoneApplicationSession(requestWindowsClientCredentials, signal) } : undefined;
  const commercial=commercialCredentials?{enabled:true,commercialIphone:true as const,projectCredentials:commercialCredentials,projectCredentialCheck:requireValidCommercialProjectCredential,appSession:(signal?:AbortSignal)=>requestCommercialIphoneApplicationSession(requestWindowsCommercialCredentials,signal)}:undefined;
  const recovery=options?.apiRecovery??(process.env.UPDATE_MANAGER_API_RECOVERY_RECEIPT&&process.env.UPDATE_MANAGER_API_RECOVERY_SHA256?{receiptFile:process.env.UPDATE_MANAGER_API_RECOVERY_RECEIPT,receiptSha256:process.env.UPDATE_MANAGER_API_RECOVERY_SHA256}:undefined);
  const apiRuntime=!process.env.VITEST&&options?.persistentCommercialApi&&commercialCredentials?createAutomaticCommercialRuntime({
    credentials:()=>commercialCredentials.acquireExisting(),appSession:(signal)=>requestCommercialIphoneApplicationSession(requestWindowsCommercialCredentials,signal),
    recovery,executionEnabled:options.apiExecutionEnabled===true}):undefined;
  const desktopPin = pin?.strong && apiRuntime && options?.apiExecutionEnabled ? { ...pin, nativeApiDesktop: true as const } : pin;
  return createLocalStatusServer(passphrase, html, fixtureReader, oauth, desktopPin, undefined, undefined, live ? projectProvider : undefined, { apiRuntime, enabled: live, appSession, client, commercial, catalogPilot: live ? readDevtestCatalogPilot(process.env.UPDATE_MANAGER_DEVTEST_CSS_PILOT) : null, ...(live ? { projectCredentialCheck: requireValidDevtestProjectCredential } : {}), ...(vault ? { revokeAppSession: () => revokePersistentDevtestApplicationSession(vault) } : {}), ...(projectCredentials ? { projectCredentials } : {}) }, undefined,
    createOperationalReleaseCatalog(readLocalGitHubCatalog));
}
export async function startBrowserDashboard(passphrase: string, html: string, pin?: { expiresAt: number; strong?: true }, options?: BrowserDashboardOptions) {
  const server = createBrowserDashboard(passphrase, html, pin, options);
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
