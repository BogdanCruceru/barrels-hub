using System.Diagnostics;
using System.Text;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using UpdateManagerDesktop;

namespace UpdateManagerMsixPoc;
internal static class Program
{
    [STAThread] private static void Main()
    {
        ApplicationConfiguration.Initialize();
        using var window = new Form { Text = "Update Manager — synthetic MSIX POC", Width = 900, Height = 600 };
        using var job = new ChildJob();
        using var web = new WebView2 { Dock = DockStyle.Fill };
        window.Controls.Add(web);
        window.Shown += async (_, _) => {
            try {
                var root = Path.GetFullPath(AppContext.BaseDirectory);
                var ui = Path.Combine(root, "ui", "index.html");
                var bridge = Path.Combine(root, "bridge", "synthetic-bridge.cjs");
                var node = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe");
                if (!File.Exists(ui) || !File.Exists(bridge) || !File.Exists(node)) throw new InvalidOperationException();
                var profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "BarrelHub", "MsixPoc", "WebView2");
                var env = await CoreWebView2Environment.CreateAsync(userDataFolder: profile);
                await web.EnsureCoreWebView2Async(env);
                var core = web.CoreWebView2; const string origin = "https://msix-poc.invalid/";
                core.Settings.AreDevToolsEnabled = false; core.Settings.AreHostObjectsAllowed = false;
                core.NavigationStarting += (_, e) => { if (e.Uri != origin) e.Cancel = true; };
                core.FrameNavigationStarting += (_, e) => e.Cancel = true;
                core.NewWindowRequested += (_, e) => e.Handled = true;
                core.LaunchingExternalUriScheme += (_, e) => e.Cancel = true;
                core.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
                core.DownloadStarting += (_, e) => e.Cancel = true;
                core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
                core.WebResourceRequested += (_, e) => {
                    bool allowed = e.Request.Method == "GET" && e.Request.Uri == origin && e.ResourceContext == CoreWebView2WebResourceContext.Document;
                    var body = allowed ? File.ReadAllBytes(ui) : Encoding.UTF8.GetBytes("BLOCKED");
                    e.Response = core.Environment.CreateWebResourceResponse(new MemoryStream(body), allowed ? 200 : 403, allowed ? "OK" : "Forbidden", "Content-Type: text/html; charset=utf-8\r\nContent-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\r\nCache-Control: no-store\r\n");
                };
                core.WebMessageReceived += async (_, e) => {
                    if (e.Source != origin || e.WebMessageAsJson != "{\"type\":\"SIMULATE\"}") return;
                    using var child = new Process { StartInfo = new ProcessStartInfo { FileName = node, UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, WorkingDirectory = root } };
                    child.StartInfo.ArgumentList.Add(bridge);
                    try {
                        if (!child.Start()) return;
                        try { job.Attach(child); } catch { child.Kill(true); return; }
                        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
                        var output = await child.StandardOutput.ReadLineAsync(timeout.Token);
                        await child.WaitForExitAsync(timeout.Token);
                        if (child.ExitCode == 0 && output == "SIMULATED_UNKNOWN") core.PostWebMessageAsJson("{\"status\":\"UNKNOWN\",\"source\":\"SIMULATED\",\"authorizedToDeploy\":false}");
                    } catch { try { if (!child.HasExited) child.Kill(true); } catch { } }
                };
                core.Navigate(origin);
            } catch { MessageBox.Show("Synthetic POC unavailable.", "Update Manager", MessageBoxButtons.OK, MessageBoxIcon.Error); window.Close(); }
        };
        Application.Run(window);
    }
}
