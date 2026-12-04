import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, sep } from "node:path";

import type { WebOnlyTargetId } from "./approved-read-only-targets";

type Protection = { protect: (value: Buffer) => Buffer; unprotect: (value: Buffer) => Buffer };
const appLoginPurpose = {
  "development-test": "devtest-app-login",
  "client-production": "client-app-login",
  commercial: "commercial-app-login",
} as const;
type AppLoginPurpose = (typeof appLoginPurpose)[WebOnlyTargetId];
export type ViewerCredentialVault = { load: () => Promise<string | null>; save: (value: string) => Promise<void>; markPending: (value: string) => Promise<void>; clear: () => Promise<void>; withLock: <T>(action: () => Promise<T>) => Promise<T> };

// The only plaintext transport is the private child-process pipe. No credential
// is placed in command arguments, the environment, logs, or a repository file.
function dpapi(value: Buffer, operation: "Protect" | "Unprotect"): Buffer {
  if (process.platform !== "win32" || !process.env.SystemRoot) throw Error("VAULT_UNAVAILABLE");
  const executable = join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const script = `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $inputBytes=[Convert]::FromBase64String([Console]::In.ReadToEnd()); $outputBytes=[Security.Cryptography.ProtectedData]::${operation}($inputBytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([Convert]::ToBase64String($outputBytes))`;
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  const result = spawnSync(executable, ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], { input: value.toString("base64"), encoding: "utf8", windowsHide: true, stdio: ["pipe", "pipe", "ignore"], timeout: 10000, maxBuffer: 100000 });
  const output = result.stdout?.trim() ?? "";
  if (result.error || result.status !== 0 || output.length < 1 || output.length > 90000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(output)) throw Error("VAULT_UNAVAILABLE");
  return Buffer.from(output, "base64");
}
const windowsProtection: Protection = { protect: value => dpapi(value, "Protect"), unprotect: value => dpapi(value, "Unprotect") };
const validToken = (value: string) => typeof value === "string" && value.length > 0 && value.length <= 8192 && /^[\x21-\x7e]+$/.test(value);
const missing = (error: unknown) => typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";

/** Fixed-purpose vault; directory and protector are injectable only for isolated tests. */
function createCredentialVault(base: string, purpose: "railway-viewer" | "devtest-session" | "devtest-project-token" | "client-project-token" | "commercial-project-token" | "client-session" | "devtest-drive-recovery" | "devtest-recovery-archive" | AppLoginPurpose, protection: Protection): ViewerCredentialVault {
  if (!isAbsolute(base)) throw Error("VAULT_UNAVAILABLE");
  const dir = join(base, "BarrelHub", "UpdateManager", "CredentialVault"), file = join(dir, `${purpose}.dat`);
  const lockName = `\\\\.\\pipe\\barrelhub-vault-${createHash("sha256").update(base.toLowerCase() + ":" + purpose).digest("hex").slice(0, 32)}`;
  const ensureDirectory = async (create: boolean) => {
    if (create) await fs.mkdir(dir, { recursive: true });
    const [actualBase, actualDir] = await Promise.all([fs.realpath(base), fs.realpath(dir)]);
    const rel = relative(actualBase.toLowerCase(), actualDir.toLowerCase());
    if (!rel || rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) throw Error("VAULT_UNAVAILABLE");
  };
  const checkFile = async () => { const stat = await fs.lstat(file); if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 1 || stat.size > 65536) throw Error("VAULT_UNAVAILABLE"); };
  return Object.freeze({
    async withLock<T>(action: () => Promise<T>): Promise<T> {
      if (process.platform !== "win32") throw Error("VAULT_UNAVAILABLE");
      const lock = createServer(socket => socket.destroy());
      try { await new Promise<void>((resolve, reject) => { lock.once("error", reject); lock.listen(lockName, () => { lock.removeListener("error", reject); resolve(); }); }); }
      catch { throw Error("VAULT_UNAVAILABLE"); }
      try { return await action(); }
      finally { await new Promise<void>(resolve => lock.close(() => resolve())); }
    },
    async load() {
      try {
        await ensureDirectory(false); await checkFile();
        const encrypted = await fs.readFile(file), clear = protection.unprotect(encrypted);
        try { const value = clear.toString("utf8"); if (!validToken(value) || !Buffer.from(value, "utf8").equals(clear)) throw Error(); return value; }
        finally { clear.fill(0); }
      } catch (error) { if (missing(error)) return null; throw Error("VAULT_UNAVAILABLE"); }
    },
    async save(value: string) {
      if (!validToken(value)) throw Error("VAULT_UNAVAILABLE");
      const clear = Buffer.from(value, "utf8"); let encrypted: Buffer;
      try { encrypted = protection.protect(clear); } catch { throw Error("VAULT_UNAVAILABLE"); } finally { clear.fill(0); }
      if (encrypted.length < 1 || encrypted.length > 65536) throw Error("VAULT_UNAVAILABLE");
      let temporary: string | undefined;
      try {
        await ensureDirectory(true);
        try { await checkFile(); } catch (error) { if (!missing(error)) throw error; }
        temporary = join(dir, `.${purpose}-${randomBytes(16).toString("hex")}.tmp`);
        const handle = await fs.open(temporary, "wx", 0o600);
        try { await handle.writeFile(encrypted); await handle.sync(); } finally { await handle.close(); }
        await fs.rename(temporary, file); temporary = undefined;
      } catch { throw Error("VAULT_UNAVAILABLE"); }
      finally { if (temporary && dirname(temporary) === dir) await fs.unlink(temporary).catch(() => {}); }
    },
    async markPending(value: string) {
      if (value !== "viewer-v1:pending" && value !== "devtest-v1:pending" && value !== "client-v1:pending") throw Error("VAULT_UNAVAILABLE");
      const clear = Buffer.from(value, "utf8"); let encrypted: Buffer;
      try { encrypted = protection.protect(clear); } catch { throw Error("VAULT_UNAVAILABLE"); } finally { clear.fill(0); }
      if (encrypted.length < 1 || encrypted.length > 65536) throw Error("VAULT_UNAVAILABLE");
      try {
        await ensureDirectory(true);
        let exists = true; try { await checkFile(); } catch (error) { if (!missing(error)) throw error; exists = false; }
        // Overwrite the existing file and flush before any rotation request.
        // An interrupted write is unreadable, never an old usable credential.
        const handle = await fs.open(file, exists ? "r+" : "wx", 0o600);
        try { await handle.writeFile(encrypted); await handle.truncate(encrypted.length); await handle.sync(); } finally { await handle.close(); }
      } catch { throw Error("VAULT_UNAVAILABLE"); }
    },
    async clear() {
      try { await ensureDirectory(false); await checkFile(); await fs.unlink(file); }
      catch (error) { if (!missing(error)) throw Error("VAULT_UNAVAILABLE"); }
    },
  });
}

export function createViewerCredentialVault(base: string, protection: Protection = windowsProtection): ViewerCredentialVault { return createCredentialVault(base, "railway-viewer", protection); }
export function createDevtestCredentialVault(base: string, protection: Protection = windowsProtection): ViewerCredentialVault { return createCredentialVault(base, "devtest-session", protection); }
export function createDevtestProjectCredentialVault(base: string, protection: Protection = windowsProtection): ViewerCredentialVault { return createCredentialVault(base, "devtest-project-token", protection); }
export function createApplicationLoginVault(base: string, target: WebOnlyTargetId, protection: Protection = windowsProtection): ViewerCredentialVault {
  if (!Object.hasOwn(appLoginPurpose, target)) throw Error("VAULT_UNAVAILABLE");
  return createCredentialVault(base, appLoginPurpose[target], protection);
}

export function createWindowsApplicationLoginVault(target: WebOnlyTargetId): ViewerCredentialVault {
  if (process.platform !== "win32") throw Error("VAULT_UNAVAILABLE");
  return createApplicationLoginVault(join(homedir(), "AppData", "Local"), target);
}

/** Storage is always outside the repository and tied to the current Windows account. */
export function createWindowsDevtestDriveRecoveryVault(): ViewerCredentialVault {
  if (process.platform !== "win32") throw Error("VAULT_UNAVAILABLE");
  return createCredentialVault(join(homedir(), "AppData", "Local"), "devtest-drive-recovery", windowsProtection);
}
export function createWindowsDevtestRecoveryArchiveVault(): ViewerCredentialVault {
  if (process.platform !== "win32") throw Error("VAULT_UNAVAILABLE");
  return createCredentialVault(join(homedir(), "AppData", "Local"), "devtest-recovery-archive", windowsProtection);
}

export function createWindowsViewerCredentialVault(): ViewerCredentialVault {
  if (process.platform !== "win32") throw Error("VAULT_UNAVAILABLE");
  return createViewerCredentialVault(join(homedir(), "AppData", "Local"));
}
export function createWindowsDevtestCredentialVault(): ViewerCredentialVault {
  if (process.platform !== "win32") throw Error("VAULT_UNAVAILABLE");
  return createDevtestCredentialVault(join(homedir(), "AppData", "Local"));
}
export function createWindowsDevtestProjectCredentialVault(): ViewerCredentialVault {
  if (process.platform !== "win32") throw Error("VAULT_UNAVAILABLE");
  return createDevtestProjectCredentialVault(join(homedir(), "AppData", "Local"));
}

export function createClientCredentialVault(base: string, protection: Protection = windowsProtection) { return createCredentialVault(base, 'client-session', protection); }
export function createClientProjectCredentialVault(base: string, protection: Protection = windowsProtection) { return createCredentialVault(base, 'client-project-token', protection); }
export function createWindowsClientCredentialVault() { if (process.platform !== 'win32') throw Error('VAULT_UNAVAILABLE'); return createClientCredentialVault(join(homedir(), 'AppData', 'Local')); }
export function createWindowsClientProjectCredentialVault() { if (process.platform !== 'win32') throw Error('VAULT_UNAVAILABLE'); return createClientProjectCredentialVault(join(homedir(), 'AppData', 'Local')); }

export function createCommercialProjectCredentialVault(base:string,protection:Protection=windowsProtection){return createCredentialVault(base,'commercial-project-token',protection)}
export function createWindowsCommercialProjectCredentialVault(){if(process.platform!=='win32')throw Error('VAULT_UNAVAILABLE');return createCommercialProjectCredentialVault(join(homedir(),'AppData','Local'))}
