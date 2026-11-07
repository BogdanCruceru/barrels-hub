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
        if (Environment.ProcessPath is not string executable) return 3;
        using var child = new Process { StartInfo = new ProcessStartInfo { FileName = executable, UseShellExecute = false, CreateNoWindow = true } };
        if (Path.GetFileNameWithoutExtension(executable).Equals("dotnet", StringComparison.OrdinalIgnoreCase)) child.StartInfo.ArgumentList.Add(Assembly.GetEntryAssembly()!.Location);
        child.StartInfo.ArgumentList.Add("--test-child");
        try { if (!child.Start()) return 4; using (var job = new ChildJob()) job.Attach(child); return child.WaitForExit(5000) ? 0 : 5; }
        catch { try { if (!child.HasExited) child.Kill(true); } catch { } return 6; }
    }
}
