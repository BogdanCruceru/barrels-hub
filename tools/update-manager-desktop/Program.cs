using System.Diagnostics;
using System.Reflection;

namespace UpdateManagerDesktop;
internal static class Program
{
    [STAThread] private static int Main(string[] args)
    {
        if (args is ["--self-test"]) return SelfTest();
        if (args is ["--test-child"]) { Thread.Sleep(TimeSpan.FromSeconds(30)); return 0; }
        var webviewTest = args is ["--webview-security-test"];
        var lifecycleTest = args is ["--child-lifecycle-test"];
        if (args.Length != 0 && !webviewTest && !lifecycleTest) return 1;
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null && !File.Exists(Path.Combine(dir.FullName, "tools", "update-manager-offline", "index.html"))) dir = dir.Parent;
        if (dir == null) { MessageBox.Show("Fișierele locale Update Manager nu sunt disponibile."); return 1; }
        ApplicationConfiguration.Initialize();
        try
        {
            using var window = new DesktopWindow(dir.FullName);
            if (!webviewTest && !lifecycleTest) { Application.Run(window); return 0; }
            var outcome = 1;
            if (webviewTest) window.Shown += async (_, _) => { outcome = await window.VerifyNavigationGuardAsync() ? 0 : 1; window.Close(); };
            else window.Shown += (_, _) => { try { using var child = window.StartSyntheticChildForTest(); window.Close(); outcome = child.WaitForExit(5000) ? 0 : 1; } catch { window.Close(); } };
            Application.Run(window); return outcome;
        }
        catch { MessageBox.Show("Pornirea aplicației locale a eșuat."); return 1; }
    }
    private static int SelfTest()
    {
        const string valid = "{\"type\":\"READ_STATUS\",\"instanceId\":\"development-test\",\"requestId\":1}";
        if (!MessagePolicy.TryRead(MessagePolicy.Origin, valid, out var id, out var request) || id != "development-test" || request != 1) return 1;
        if (MessagePolicy.TryRead("https://evil.invalid/", valid, out _, out _) || MessagePolicy.TryRead(MessagePolicy.Origin, valid.Replace("development-test", "unknown"), out _, out _) || MessagePolicy.TryRead(MessagePolicy.Origin, valid.Replace("READ_STATUS", "DEPLOY"), out _, out _) || MessagePolicy.TryRead(MessagePolicy.Origin, valid.Replace("\"requestId\":1", "\"requestId\":1,\"path\":\"secret\""), out _, out _) || MessagePolicy.AllowedNavigation("https://evil.invalid/")) return 2;
        if (!MessagePolicy.AllowedNavigation(MessagePolicy.Origin) || MessagePolicy.AllowedNavigation(MessagePolicy.Origin + "#fragment") || MessagePolicy.AllowedNavigation("file:///C:/test") || MessagePolicy.TryRead(MessagePolicy.Origin, "{\"type\":\"READ_STATUS\",\"instanceId\":\"commercial\",\"requestId\":0}", out _, out _) || MessagePolicy.TryRead(MessagePolicy.Origin, "{\"type\":\"READ_STATUS\",\"type\":\"DEPLOY\",\"instanceId\":\"commercial\",\"requestId\":1}", out _, out _)) return 7;
        var simulated = valid.Replace("READ_STATUS", "SIMULATE_OAUTH");
        if (!MessagePolicy.TrySimulation(MessagePolicy.Origin, simulated, out _, out _) || MessagePolicy.TrySimulation("https://evil.invalid/", simulated, out _, out _) || MessagePolicy.TrySimulation(MessagePolicy.Origin, simulated.Replace("SIMULATE_OAUTH", "LIVE_OAUTH"), out _, out _) || MessagePolicy.TrySimulation(MessagePolicy.Origin, simulated.Replace("\"requestId\":1", "\"requestId\":1,\"url\":\"https://example.invalid\""), out _, out _)) return 8;
        var oauth = valid.Replace("READ_STATUS", "CONNECT_OAUTH");
        if (!MessagePolicy.TryOAuth(MessagePolicy.Origin, oauth, out _, out _) || MessagePolicy.TryOAuth("https://evil.invalid/", oauth, out _, out _) || MessagePolicy.TryOAuth(MessagePolicy.Origin, oauth.Replace("commercial", "unknown").Replace("development-test", "unknown"), out _, out _)) return 9;
        var authUrl = "https://backboard.railway.com/oauth/auth?response_type=code&client_id=rlwy_oaci_1Ctdu75q041U6rBfUOjuoPnr&redirect_uri=http%3A%2F%2F127.0.0.1%3A43187%2Foauth%2Fcallback&scope=openid+project%3Aviewer&state=" + new string('a', 43) + "&code_challenge=" + new string('b', 43) + "&code_challenge_method=S256";
        if (!MessagePolicy.AllowedAuthorizationUri(authUrl) || MessagePolicy.AllowedAuthorizationUri(authUrl.Replace("backboard.railway.com", "example.invalid")) || MessagePolicy.AllowedAuthorizationUri(authUrl + "&extra=x")) return 10;
        const string diagnosticFixture = "{\"type\":\"RESULT\",\"instanceId\":\"commercial\",\"status\":\"UNKNOWN\",\"provenance\":\"UNVERIFIED\",\"authorizedToDeploy\":false,\"diagnostics\":[\"GRAPHQL_FAILED\",\"TOKEN_MISSING\",\"TOKEN_TYPE_INVALID\",\"TOKEN_SCOPE_INVALID\",\"TOKEN_EXPIRATION_INVALID\",\"REFRESH_TOKEN_UNEXPECTED\",\"synthetic-secret\"],\"services\":{\"api\":null,\"web\":null}}";
        var sanitized = System.Text.Json.JsonSerializer.Serialize(DesktopWindow.SanitizeOAuth(diagnosticFixture, "commercial"));
        if (!new[] { "GRAPHQL_FAILED", "TOKEN_MISSING", "TOKEN_TYPE_INVALID", "TOKEN_SCOPE_INVALID", "TOKEN_EXPIRATION_INVALID", "REFRESH_TOKEN_UNEXPECTED" }.All(code => sanitized.Contains(code, StringComparison.Ordinal)) || sanitized.Contains("synthetic-secret", StringComparison.Ordinal)) return 11;
        var proofKey = System.Security.Cryptography.RandomNumberGenerator.GetBytes(32);
        var fakePayload = Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes("{\"instanceId\":\"commercial\",\"status\":\"UNKNOWN\",\"provenance\":\"VERIFIED\",\"authorizedToDeploy\":false}"));
        var forgedEnvelope = System.Text.Json.JsonSerializer.Serialize(new { type = "VERIFIED_RESULT", payload = fakePayload, mac = new string('0', 64) });
        var forged = System.Text.Json.JsonSerializer.Serialize(DesktopWindow.SanitizeOAuthEnvelope(forgedEnvelope, "commercial", proofKey));
        if (forged.Contains("\"provenance\":\"VERIFIED\"", StringComparison.Ordinal)) return 12;
        string SignedFixture(DateTimeOffset time)
        {
            var data = new { instanceId = "commercial", status = "UNKNOWN", provenance = "VERIFIED", authorizedToDeploy = false, observedAt = time.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'"), services = new { api = new { id = "11111111-1111-1111-1111-111111111111", sha = new string('a', 40), state = "SUCCESS" }, web = new { id = "22222222-2222-2222-2222-222222222222", sha = new string('b', 40), state = "SUCCESS" } } };
            var payload = Convert.ToBase64String(System.Text.Json.JsonSerializer.SerializeToUtf8Bytes(data));
            var mac = Convert.ToHexString(System.Security.Cryptography.HMACSHA256.HashData(proofKey, System.Text.Encoding.UTF8.GetBytes(payload))).ToLowerInvariant();
            return System.Text.Json.JsonSerializer.Serialize(new { type = "VERIFIED_RESULT", payload, mac });
        }
        var recent = System.Text.Json.JsonSerializer.Serialize(DesktopWindow.SanitizeOAuthEnvelope(SignedFixture(DateTimeOffset.UtcNow), "commercial", proofKey));
        var stale = System.Text.Json.JsonSerializer.Serialize(DesktopWindow.SanitizeOAuthEnvelope(SignedFixture(DateTimeOffset.UtcNow.AddSeconds(-61)), "commercial", proofKey));
        if (!recent.Contains("\"provenance\":\"VERIFIED\"", StringComparison.Ordinal) || stale.Contains("\"provenance\":\"VERIFIED\"", StringComparison.Ordinal)) return 13;
        var wrongTarget = System.Text.Json.JsonSerializer.Serialize(DesktopWindow.SanitizeOAuthEnvelope(SignedFixture(DateTimeOffset.UtcNow), "development-test", proofKey));
        var unsignedClaim = System.Text.Json.JsonSerializer.Serialize(DesktopWindow.SanitizeOAuthEnvelope(diagnosticFixture.Replace("UNVERIFIED", "VERIFIED"), "commercial", proofKey));
        if (wrongTarget.Contains("\"provenance\":\"VERIFIED\"", StringComparison.Ordinal) || unsignedClaim.Contains("\"provenance\":\"VERIFIED\"", StringComparison.Ordinal)) return 14;
        if (Environment.ProcessPath is not string executable) return 3;
        using var child = new Process { StartInfo = new ProcessStartInfo { FileName = executable, UseShellExecute = false, CreateNoWindow = true } };
        if (Path.GetFileNameWithoutExtension(executable).Equals("dotnet", StringComparison.OrdinalIgnoreCase)) child.StartInfo.ArgumentList.Add(Assembly.GetEntryAssembly()!.Location);
        child.StartInfo.ArgumentList.Add("--test-child");
        try { if (!child.Start()) return 4; using (var job = new ChildJob()) job.Attach(child); return child.WaitForExit(5000) ? 0 : 5; }
        catch { try { if (!child.HasExited) child.Kill(true); } catch { } return 6; }
    }
}
