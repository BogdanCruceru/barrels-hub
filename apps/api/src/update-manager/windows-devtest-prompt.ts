import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { join } from "node:path";

type Credentials = { username: string; pin: string };
type Start = (file: string, args: string[]) => Pick<ChildProcessWithoutNullStreams, "stdout" | "once" | "kill">;
// A hidden launcher can override the first native ShowWindow call even though
// WinForms reports the form as visible. Show the form after that first call.
const showNativeDialog = `
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class UpdateManagerDialogWindow {
  [DllImport("user32.dll")]
  public static extern bool ShowWindow(IntPtr handle, int command);
}
'@
$form.Add_Shown({ [void][UpdateManagerDialogWindow]::ShowWindow($form.Handle, 5) })
`;
const appScript = `
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$form=New-Object Windows.Forms.Form
$form.Text='Conectare Development/Test'; $form.Width=430; $form.Height=225; $form.StartPosition='CenterScreen'; $form.TopMost=$true
$userLabel=New-Object Windows.Forms.Label; $userLabel.Text='Utilizator'; $userLabel.SetBounds(18,18,380,20)
$userBox=New-Object Windows.Forms.TextBox; $userBox.MaxLength=50; $userBox.SetBounds(18,40,380,25)
$pinLabel=New-Object Windows.Forms.Label; $pinLabel.Text='PIN'; $pinLabel.SetBounds(18,75,380,20)
$pinBox=New-Object Windows.Forms.TextBox; $pinBox.MaxLength=4; $pinBox.UseSystemPasswordChar=$true; $pinBox.SetBounds(18,97,380,25)
$ok=New-Object Windows.Forms.Button; $ok.Text='Conectează'; $ok.DialogResult=[Windows.Forms.DialogResult]::OK; $ok.SetBounds(216,137,88,30)
$cancel=New-Object Windows.Forms.Button; $cancel.Text='Anulează'; $cancel.DialogResult=[Windows.Forms.DialogResult]::Cancel; $cancel.SetBounds(310,137,88,30)
$form.Controls.AddRange(@($userLabel,$userBox,$pinLabel,$pinBox,$ok,$cancel)); $form.AcceptButton=$ok; $form.CancelButton=$cancel
${showNativeDialog}
if ($form.ShowDialog() -eq [Windows.Forms.DialogResult]::OK) { [Console]::Out.Write((ConvertTo-Json -Compress @{username=$userBox.Text;pin=$pinBox.Text})) }
$userBox.Clear(); $pinBox.Clear(); $form.Dispose()
`;
const projectScript = `
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$form=New-Object Windows.Forms.Form
$form.Text='Conectare Railway Development/Test'; $form.Width=460; $form.Height=180; $form.StartPosition='CenterScreen'; $form.TopMost=$true
$label=New-Object Windows.Forms.Label; $label.Text='Credențială de proiect Development/Test'; $label.SetBounds(18,18,410,20)
$inputBox=New-Object Windows.Forms.TextBox; $inputBox.MaxLength=8192; $inputBox.UseSystemPasswordChar=$true; $inputBox.SetBounds(18,42,410,25)
$ok=New-Object Windows.Forms.Button; $ok.Text='Conectează'; $ok.DialogResult=[Windows.Forms.DialogResult]::OK; $ok.SetBounds(246,80,88,30)
$cancel=New-Object Windows.Forms.Button; $cancel.Text='Anulează'; $cancel.DialogResult=[Windows.Forms.DialogResult]::Cancel; $cancel.SetBounds(340,80,88,30)
$form.Controls.AddRange(@($label,$inputBox,$ok,$cancel)); $form.AcceptButton=$ok; $form.CancelButton=$cancel
${showNativeDialog}
if ($form.ShowDialog() -eq [Windows.Forms.DialogResult]::OK) { [Console]::Out.Write((ConvertTo-Json -Compress @{credential=$inputBox.Text})) }
$inputBox.Clear(); $form.Dispose()
`;
const defaultStart: Start = (file, args) => spawn(file, args, { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }) as unknown as ChildProcessWithoutNullStreams;

function requestDialog<T>(script: string, maxOutput: number, errors: { start: string; process: string; cancelled: string; invalid: string }, parse: (value: unknown) => T | undefined, signal?: AbortSignal, start: Start = defaultStart): Promise<T> {
  if (process.platform !== "win32" || !process.env.SystemRoot) return Promise.reject(Error(errors.start));
  if (signal?.aborted) return Promise.reject(Error(errors.cancelled));
  const executable = join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), encoded = Buffer.from(script, "utf16le").toString("base64");
  return new Promise((resolve, reject) => {
    let child: ReturnType<Start>;
    try { child = start(executable, ["-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand", encoded]); }
    catch { reject(Error(errors.start)); return; }
    let value = "", done = false;
    const finish = (credentials?: T, error = errors.start) => {
      if (done) return; done = true; signal?.removeEventListener("abort", abort); value = "";
      if (credentials !== undefined) resolve(credentials); else reject(Error(error));
    };
    const stop = (error: string) => { try { child.kill(); } catch {} finish(undefined, error); };
    const abort = () => stop(errors.cancelled);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => { value += chunk; if (value.length > maxOutput) stop(errors.invalid); });
    child.once("error", () => finish());
    child.once("close", (code: number | null) => {
      try {
        if (code !== 0) return finish(undefined, errors.process);
        if (!value) return finish(undefined, errors.cancelled);
        const credentials = parse(JSON.parse(value));
        if (credentials === undefined) return finish(undefined, errors.invalid);
        finish(credentials);
      } catch { finish(undefined, errors.invalid); }
    });
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
  });
}

/** Initial sign-in is graphical; credentials travel only through a private pipe. */
export function requestWindowsDevtestCredentials(signal?: AbortSignal, start: Start = defaultStart, client: boolean|'commercial' = false): Promise<Credentials> {
  return requestDialog(client==='commercial'?appScript.replace("Conectare Development/Test","Conectare Report & Track Commercial"):client ? appScript.replace("Conectare Development/Test", "Conectare Client Production") : appScript, 4096, { start: "APPLICATION_DIALOG_START_FAILED", process: "APPLICATION_DIALOG_PROCESS_FAILED", cancelled: "APPLICATION_DIALOG_CANCELLED", invalid: "APPLICATION_DIALOG_INVALID_RESPONSE" }, parsed => {
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
    const item = parsed as Record<string, unknown>;
    if (Object.keys(item).sort().join(",") !== "pin,username" || typeof item.username !== "string" || !/^[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*$/.test(item.username) || item.username.length < 3 || item.username.length > 50 || typeof item.pin !== "string" || !/^\d{4}$/.test(item.pin)) return;
    return { username: item.username, pin: item.pin };
  }, signal, start);
}

/** One-time project-token entry; the dashboard never receives the value. */
export function requestWindowsDevtestProjectToken(signal?: AbortSignal, start: Start = defaultStart, client: boolean|'commercial' = false): Promise<string> {
  return requestWindowsMaskedCredential(client==='commercial' ? projectScript.replaceAll("Development/Test","Report & Track Commercial").replaceAll("DevTest","Commercial") : client ? projectScript.replaceAll("Development/Test", "Client Production").replaceAll("DevTest", "Client Production") : projectScript, signal, start);
}

export function requestWindowsDevtestDriveGrant(signal?: AbortSignal, start: Start = defaultStart): Promise<string> {
  const script = projectScript.replace("Conectare Railway Development/Test", "Google Drive Recovery Development/Test")
    .replace("Credențială de proiect Development/Test", "Configurație OAuth Drive autorizată (JSON compact)");
  return requestWindowsMaskedCredential(script, signal, start);
}

function requestWindowsMaskedCredential(script: string, signal?: AbortSignal, start: Start = defaultStart) {
  return requestDialog(script, 16384, { start: "CREDENTIAL_UNAVAILABLE", process: "CREDENTIAL_UNAVAILABLE", cancelled: "CREDENTIAL_CANCELLED", invalid: "CREDENTIAL_UNAVAILABLE" }, parsed => {
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
    const item = parsed as Record<string, unknown>, credential = item.credential;
    if (Object.keys(item).join(",") !== "credential" || typeof credential !== "string" || credential.length < 1 || credential.length > 8192 || !/^[\x21-\x7e]+$/.test(credential)) return;
    return credential;
  }, signal, start);
}

export function requestWindowsDevtestArchivePassword(signal?: AbortSignal, start: Start = defaultStart) {
  const script = projectScript.replace("Conectare Railway Development/Test", "Arhivă Recovery Development/Test")
    .replace("$ErrorActionPreference='Stop'", "$ErrorActionPreference='Stop'; [Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)")
    .replace("Credențială de proiect Development/Test", "Parola arhivei Recovery și confirmarea sa")
    .replace("$form.Height=180", "$form.Height=215")
    .replace("$inputBox.MaxLength=8192", "$inputBox.MaxLength=255")
    .replace("$ok=New-Object Windows.Forms.Button", "$confirm=New-Object Windows.Forms.TextBox; $confirm.MaxLength=255; $confirm.UseSystemPasswordChar=$true; $confirm.SetBounds(18,77,410,25); $form.Controls.Add($confirm); $ok=New-Object Windows.Forms.Button")
    .replace("246,80", "246,115").replace("340,80", "340,115")
    .replace("$ok.Text='Conectează'", "$ok.Text='Confirmă'")
    .replace("@{credential=$inputBox.Text}", "@{password=$inputBox.Text;confirmation=$confirm.Text}")
    .replace("$inputBox.Clear(); $form.Dispose()", "$inputBox.Clear(); $confirm.Clear(); $form.Dispose()");
  return requestDialog(script, 4096,
    { start: "ARCHIVE_PASSWORD_UNAVAILABLE", process: "ARCHIVE_PASSWORD_UNAVAILABLE", cancelled: "ARCHIVE_PASSWORD_CANCELLED", invalid: "ARCHIVE_PASSWORD_INVALID" }, parsed => {
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
      const { password, confirmation } = parsed as Record<string, unknown>;
      if (typeof password === "string" && password === confirmation && Buffer.byteLength(password) >= 1 &&
          Buffer.byteLength(password) <= 255 && !/[\u0000-\u001f\u007f]/.test(password)) return password;
    }, signal, start);
}

export function requestWindowsClientCredentials(signal?: AbortSignal, start: Start = defaultStart) { return requestWindowsDevtestCredentials(signal, start, true); }
export function requestWindowsClientProjectToken(signal?: AbortSignal, start: Start = defaultStart) { return requestWindowsDevtestProjectToken(signal, start, true); }

export function requestWindowsCommercialCredentials(signal?:AbortSignal,start:Start=defaultStart){return requestWindowsDevtestCredentials(signal,start,'commercial')}
export function requestWindowsCommercialProjectToken(signal?:AbortSignal,start:Start=defaultStart){return requestWindowsDevtestProjectToken(signal,start,'commercial')}
