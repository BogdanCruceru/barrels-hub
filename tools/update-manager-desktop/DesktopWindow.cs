using System.Diagnostics;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Security.Cryptography;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace UpdateManagerDesktop;

internal sealed class DesktopWindow : Form
{
    private readonly WebView2 web = new() { Dock = DockStyle.Fill };
    private readonly CancellationTokenSource closing = new();
    private readonly ChildJob job = new();
    private readonly string root;
    private bool busy;
    private readonly TaskCompletionSource<bool> documentReady = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly TaskCompletionSource<bool> probeNavigationBlocked = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly TaskCompletionSource<bool> probeMessageRejected = new(TaskCreationOptions.RunContinuationsAsynchronously);

    internal DesktopWindow(string repositoryRoot)
    {
        root = repositoryRoot; Text = "Update Manager — read-only"; Width = 1100; Height = 800; MinimumSize = new Size(360, 500);
        Controls.Add(web); Shown += async (_, _) => await InitializeAsync();
        FormClosing += (_, _) => { closing.Cancel(); job.Dispose(); };
    }
    private async Task InitializeAsync()
    {
        try
        {
            var profile = Path.Combine(root, "tools", "update-manager-desktop", "bin", "webview2-profile");
            var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: profile);
            await web.EnsureCoreWebView2Async(environment);
            var core = web.CoreWebView2;
            core.Settings.AreDevToolsEnabled = false; core.Settings.AreDefaultContextMenusEnabled = false; core.Settings.AreBrowserAcceleratorKeysEnabled = false; core.Settings.AreHostObjectsAllowed = false;
            core.NavigationStarting += (_, e) => { if (!MessagePolicy.AllowedNavigation(e.Uri)) { e.Cancel = true; if (e.Uri == "https://example.invalid/") probeNavigationBlocked.TrySetResult(true); } };
            core.NavigationCompleted += (_, e) => documentReady.TrySetResult(e.IsSuccess);
            core.FrameNavigationStarting += (_, e) => e.Cancel = true;
            core.NewWindowRequested += (_, e) => e.Handled = true;
            core.LaunchingExternalUriScheme += (_, e) => e.Cancel = true;
            core.DownloadStarting += (_, e) => e.Cancel = true;
            core.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
            core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
            core.WebResourceRequested += (_, e) => {
                var allowed = e.Request.Method == "GET" && e.Request.Uri == MessagePolicy.Origin && e.ResourceContext == CoreWebView2WebResourceContext.Document;
                var body = allowed ? File.ReadAllBytes(Path.Combine(root, "tools", "update-manager-offline", "index.html")) : Encoding.UTF8.GetBytes("BLOCKED");
                e.Response = core.Environment.CreateWebResourceResponse(new MemoryStream(body), allowed ? 200 : 403, allowed ? "OK" : "Forbidden", "Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nContent-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\r\n");
            };
            core.WebMessageReceived += async (_, e) => {
                var oauth = MessagePolicy.TryOAuth(e.Source, e.WebMessageAsJson, out var id, out var requestId);
                var simulation = !oauth && MessagePolicy.TrySimulation(e.Source, e.WebMessageAsJson, out id, out requestId);
                if (!oauth && !simulation && !MessagePolicy.TryRead(e.Source, e.WebMessageAsJson, out id, out requestId)) { probeMessageRejected.TrySetResult(true); return; }
                if (busy) return;
                busy = true;
                try { var value = oauth ? await ReadOAuthAsync(id, closing.Token) : await ReadStatusAsync(id, closing.Token, simulation); if (!closing.IsCancellationRequested) core.PostWebMessageAsJson(JsonSerializer.Serialize(new { type = "STATUS_RESULT", requestId, data = value })); }
                finally { busy = false; }
            };
            core.Navigate(MessagePolicy.Origin);
        }
        catch { documentReady.TrySetResult(false); if (!closing.IsCancellationRequested) MessageBox.Show("Pornirea interfeței locale a eșuat.", "Update Manager", MessageBoxButtons.OK, MessageBoxIcon.Error); Close(); }
    }
    private async Task<object> ReadOAuthAsync(string instanceId, CancellationToken token)
    {
        var node = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe");
        var script = Path.Combine(root, "apps", "api", "dist", "update-manager", "desktop-oauth-live.js");
        if (!File.Exists(node) || !File.Exists(script)) return OAuthFallback();
        using var child = new Process { StartInfo = new ProcessStartInfo { FileName = node, UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true, WorkingDirectory = root } };
        child.StartInfo.ArgumentList.Add(script);
        foreach (var name in new[] { "NODE_OPTIONS", "NODE_PATH", "NODE_EXTRA_CA_CERTS", "NODE_TLS_REJECT_UNAUTHORIZED", "NODE_USE_ENV_PROXY", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY" }) child.StartInfo.Environment.Remove(name);
        var proofKey = RandomNumberGenerator.GetBytes(32);
        try
        {
            if (!child.Start()) return OAuthFallback();
            try { job.Attach(child); } catch { child.Kill(true); return OAuthFallback(); }
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token); timeout.CancelAfter(TimeSpan.FromMinutes(6));
            var errors = child.StandardError.ReadToEndAsync(timeout.Token);
            await child.StandardInput.WriteAsync(JsonSerializer.Serialize(new { instanceId, proofKey = Convert.ToHexString(proofKey).ToLowerInvariant() })); child.StandardInput.Close();
            var first = await child.StandardOutput.ReadLineAsync(timeout.Token);
            if (first is null || first.Length > 8192) return OAuthFallback();
            using var open = JsonDocument.Parse(first); var message = open.RootElement;
            if (message.GetProperty("type").GetString() != "OPEN_BROWSER" || message.GetProperty("authorizationUrl").GetString() is not string url || !MessagePolicy.AllowedAuthorizationUri(url)) return OAuthFallback();
            using var browser = Process.Start(new ProcessStartInfo { FileName = url, UseShellExecute = true });
            var result = await child.StandardOutput.ReadLineAsync(timeout.Token);
            await child.WaitForExitAsync(timeout.Token); await errors;
            if (child.ExitCode != 0 || result is null || result.Length > 8192) return OAuthFallback();
            return SanitizeOAuthEnvelope(result, instanceId, proofKey);
        }
        catch { return OAuthFallback(); }
        finally { CryptographicOperations.ZeroMemory(proofKey); try { if (!child.HasExited) child.Kill(true); } catch { } }
    }
    internal static object SanitizeOAuthEnvelope(string json, string id, byte[] proofKey)
    {
        try
        {
            using var envelope = JsonDocument.Parse(json); var root = envelope.RootElement;
            if (root.GetProperty("type").GetString() != "VERIFIED_RESULT") return SanitizeOAuth(json, id);
            var payload = root.GetProperty("payload").GetString(); var macText = root.GetProperty("mac").GetString();
            if (payload is null || payload.Length > 4096 || macText is null || !Regex.IsMatch(macText, "^[a-f0-9]{64}$")) return OAuthFallback();
            var actual = Convert.FromHexString(macText); var expected = HMACSHA256.HashData(proofKey, Encoding.UTF8.GetBytes(payload));
            if (!CryptographicOperations.FixedTimeEquals(actual, expected)) return OAuthFallback();
            using var doc = JsonDocument.Parse(Convert.FromBase64String(payload)); var item = doc.RootElement;
            if (item.GetProperty("instanceId").GetString() != id || item.GetProperty("status").GetString() != "UNKNOWN" || item.GetProperty("provenance").GetString() != "VERIFIED" || item.GetProperty("authorizedToDeploy").ValueKind != JsonValueKind.False) return OAuthFallback();
            var timestamp = item.GetProperty("observedAt").GetString();
            if (!DateTimeOffset.TryParseExact(timestamp, "yyyy-MM-dd'T'HH:mm:ss.fff'Z'", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal | System.Globalization.DateTimeStyles.AdjustToUniversal, out var observed) || observed > DateTimeOffset.UtcNow || DateTimeOffset.UtcNow - observed > TimeSpan.FromSeconds(60)) return OAuthFallback();
            var services = item.GetProperty("services");
            object? Service(string role) { var row = services.GetProperty(role); if (row.ValueKind != JsonValueKind.Object || row.GetProperty("state").GetString() != "SUCCESS") return null; var dep = TextField(row, "id", "^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$"); var sha = TextField(row, "sha", "^[a-f0-9]{40}$"); return dep is null || sha is null ? null : new { id = dep, sha }; }
            var api = Service("api"); var web = Service("web");
            if (api is null || web is null || services.GetProperty("api").GetProperty("id").GetString() == services.GetProperty("web").GetProperty("id").GetString()) return OAuthFallback();
            return new { status = "UNKNOWN", provenance = "VERIFIED", authorizedToDeploy = false, observedAt = timestamp, diagnostics = Array.Empty<string>(), services = new { api, web } };
        }
        catch { return OAuthFallback(); }
    }
    private static object OAuthFallback() => new { status = "UNKNOWN", provenance = "UNVERIFIED", authorizedToDeploy = false, diagnostics = Array.Empty<string>(), services = new { api = (object?)null, web = (object?)null } };
    internal static object SanitizeOAuth(string json, string id)
    {
        try
        {
            using var doc = JsonDocument.Parse(json); var r = doc.RootElement;
            if (r.GetProperty("type").GetString() != "RESULT" || r.GetProperty("instanceId").GetString() != id || r.GetProperty("status").GetString() != "UNKNOWN" || r.GetProperty("provenance").GetString() != "UNVERIFIED" || r.GetProperty("authorizedToDeploy").ValueKind != JsonValueKind.False) return OAuthFallback();
            var services = r.GetProperty("services");
            var diagnostics = new List<string>();
            if (r.TryGetProperty("diagnostics", out var codes) && codes.ValueKind == JsonValueKind.Array) foreach (var code in codes.EnumerateArray()) if (code.ValueKind == JsonValueKind.String && code.GetString() is string value && value is "TOKEN_EXCHANGE_FAILED" or "TOKEN_VALIDATION_FAILED" or "TOKEN_MISSING" or "TOKEN_TYPE_INVALID" or "TOKEN_SCOPE_INVALID" or "TOKEN_EXPIRATION_INVALID" or "REFRESH_TOKEN_UNEXPECTED" or "PERMISSION_DENIED" or "GRAPHQL_FAILED" or "IDENTITY_MISMATCH" or "INCOMPLETE_RESPONSE") { if (!diagnostics.Contains(value)) diagnostics.Add(value); }
            object? Service(string role) { var row = services.GetProperty(role); if (row.ValueKind != JsonValueKind.Object) return null; var dep = TextField(row, "id", "^[a-f0-9-]{36}$"); var sha = TextField(row, "sha", "^[a-f0-9]{40}$"); return dep is null || sha is null ? null : new { id = dep, sha }; }
            return new { status = "UNKNOWN", provenance = "UNVERIFIED", authorizedToDeploy = false, diagnostics, observedAt = TextField(r, "observedAt", "^[0-9T:.Z-]{20,24}$"), services = new { api = Service("api"), web = Service("web") } };
        }
        catch { return OAuthFallback(); }
    }
    // A fixed synthetic navigation exercises the real WebView2 event path; no Railway call occurs.
    internal async Task<bool> VerifyNavigationGuardAsync()
    {
        try
        {
            if (!await documentReady.Task.WaitAsync(TimeSpan.FromSeconds(20))) return false;
            await web.CoreWebView2.ExecuteScriptAsync("window.chrome.webview.postMessage({type:'DEPLOY',instanceId:'development-test',requestId:1})");
            if (!await probeMessageRejected.Task.WaitAsync(TimeSpan.FromSeconds(5))) return false;
            await web.CoreWebView2.ExecuteScriptAsync("location.href='https://example.invalid/'");
            return await probeNavigationBlocked.Task.WaitAsync(TimeSpan.FromSeconds(5));
        }
        catch { return false; }
    }
    // Used only by the explicit local self-test; never reachable from a WebView message.
    internal Process StartSyntheticChildForTest()
    {
        var executable = Environment.ProcessPath ?? throw new InvalidOperationException("PROCESS_UNAVAILABLE");
        var child = new Process { StartInfo = new ProcessStartInfo { FileName = executable, UseShellExecute = false, CreateNoWindow = true } };
        if (Path.GetFileNameWithoutExtension(executable).Equals("dotnet", StringComparison.OrdinalIgnoreCase)) child.StartInfo.ArgumentList.Add(System.Reflection.Assembly.GetEntryAssembly()!.Location);
        child.StartInfo.ArgumentList.Add("--test-child");
        try { if (!child.Start()) throw new InvalidOperationException("TEST_CHILD_FAILED"); job.Attach(child); return child; }
        catch { try { if (!child.HasExited) child.Kill(true); } catch { } child.Dispose(); throw; }
    }
    private async Task<object> ReadStatusAsync(string instanceId, CancellationToken token, bool simulation)
    {
        var node = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe");
        var script = Path.Combine(root, "apps", "api", "dist", "update-manager", "desktop-status-bridge.js");
        if (!File.Exists(node) || !File.Exists(script)) return SafeFallback(instanceId);
        using var child = new Process { StartInfo = new ProcessStartInfo { FileName = node, UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true, WorkingDirectory = root } };
        child.StartInfo.ArgumentList.Add(script);
        try
        {
            if (!child.Start()) return SafeFallback(instanceId);
            try { job.Attach(child); } catch { child.Kill(entireProcessTree: true); return SafeFallback(instanceId); }
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token); timeout.CancelAfter(TimeSpan.FromSeconds(55));
            var output = child.StandardOutput.ReadToEndAsync(timeout.Token); var error = child.StandardError.ReadToEndAsync(timeout.Token);
            await child.StandardInput.WriteAsync(simulation ? JsonSerializer.Serialize(new { instanceId, operation = "SIMULATE_OAUTH" }) : JsonSerializer.Serialize(new { instanceId })); child.StandardInput.Close();
            await child.WaitForExitAsync(timeout.Token); var text = await output; await error;
            if (child.ExitCode != 0 || text.Length > 65536) return SafeFallback(instanceId);
            return simulation ? SanitizeSimulation(text) : Sanitize(text, instanceId);
        }
        catch { try { if (!child.HasExited) child.Kill(entireProcessTree: true); } catch { } return SafeFallback(instanceId); }
    }
    private static object SanitizeSimulation(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(json); var root = doc.RootElement;
            if (root.GetProperty("status").GetString() != "UNKNOWN" || root.GetProperty("provenance").GetString() != "SIMULATED_UNVERIFIED" || root.GetProperty("authorizedToDeploy").ValueKind != JsonValueKind.False || root.GetProperty("liveOAuthEnabled").ValueKind != JsonValueKind.False) throw new InvalidOperationException();
            var services = root.GetProperty("services");
            return new { status = "UNKNOWN", provenance = "SIMULATED_UNVERIFIED", authorizedToDeploy = false, liveOAuthEnabled = false, services = new { api = TextField(services, "api", "^[a-f0-9]{40}$"), web = TextField(services, "web", "^[a-f0-9]{40}$") } };
        }
        catch { return new { status = "UNKNOWN", provenance = "SIMULATED_UNVERIFIED", authorizedToDeploy = false, liveOAuthEnabled = false, services = new { api = (string?)null, web = (string?)null } }; }
    }
    private static object SafeFallback(string id) => new { instanceId = id, status = "UNKNOWN", authorizedToDeploy = false, observedAt = (string?)null, diagnostics = new[] { "IDENTITY_CLI_EXECUTION_FAILED" }, services = new { api = new { serviceId = (string?)null, active = (object?)null, latest = (object?)null }, web = new { serviceId = (string?)null, active = (object?)null, latest = (object?)null } } };
    private static string? TextField(JsonElement obj, string name, string pattern) => obj.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String && v.GetString() is string s && Regex.IsMatch(s, pattern, RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100)) ? s : null;
    private static object Sanitize(string json, string id)
    {
        try
        {
            using var doc = JsonDocument.Parse(json); var r = doc.RootElement;
            if (r.ValueKind != JsonValueKind.Object || !r.TryGetProperty("instanceId", out var ident) || ident.GetString() != id || !r.TryGetProperty("authorizedToDeploy", out var flag) || flag.ValueKind != JsonValueKind.False || !r.TryGetProperty("services", out var services) || services.ValueKind != JsonValueKind.Object) return SafeFallback(id);
            var status = TextField(r, "status", "^(UNKNOWN|BLOCKED)$") ?? "UNKNOWN";
            var observed = TextField(r, "observedAt", "^[0-9T:.Z-]{20,24}$");
            var validDiagnostics = new List<string>();
            if (r.TryGetProperty("diagnostics", out var d) && d.ValueKind == JsonValueKind.Array) foreach (var item in d.EnumerateArray()) if (item.ValueKind == JsonValueKind.String && item.GetString() is string v && Regex.IsMatch(v, "^(IDENTITY_UNVERIFIED|(IDENTITY|API|WEB)_(CLI_LAUNCH_UNAVAILABLE|CLI_LAUNCH_DENIED|CLI_TIMEOUT|PROVIDER_ACCESS_DENIED|CLI_EXECUTION_FAILED|JSON_INVALID|RESPONSE_INCOMPLETE))$")) validDiagnostics.Add(v);
            object Service(string role)
            {
                if (!services.TryGetProperty(role, out var s) || s.ValueKind != JsonValueKind.Object) return new { serviceId = (string?)null, active = (object?)null, latest = (object?)null };
                var serviceId = TextField(s, "serviceId", "^[a-f0-9-]{36}$"); object? last = null;
                if (s.TryGetProperty("latest", out var value) && value.ValueKind == JsonValueKind.Object)
                {
                    var dep = TextField(value, "id", "^[a-f0-9-]{36}$"); var state = TextField(value, "state", "^(SUCCESS|FAILED|CRASHED|BUILDING|DEPLOYING|INITIALIZING|WAITING|QUEUED|REMOVED|REMOVING|SKIPPED|SLEEPING)$");
                    if (dep != null && state != null) last = new { id = dep, state, createdAt = TextField(value, "createdAt", "^[0-9T:.Z-]{20,24}$"), sha = TextField(value, "sha", "^[a-f0-9]{40}$") };
                }
                return new { serviceId, active = (object?)null, latest = last };
            }
            return new { instanceId = id, status, authorizedToDeploy = false, observedAt = observed, diagnostics = validDiagnostics, services = new { api = Service("api"), web = Service("web") } };
        }
        catch { return SafeFallback(id); }
    }
}
