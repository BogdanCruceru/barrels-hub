using System.Text.Json;

namespace UpdateManagerDesktop;

internal static class MessagePolicy
{
    internal const string Origin = "https://update-manager.local/";
    private static readonly HashSet<string> Targets = ["development-test", "client-production", "commercial"];
    internal static bool AllowedNavigation(string uri) => uri == Origin;
    internal static bool TryRead(string source, string json, out string instance, out int requestId)
        => TryRequest(source, json, "READ_STATUS", out instance, out requestId);
    internal static bool TrySimulation(string source, string json, out string instance, out int requestId)
        => TryRequest(source, json, "SIMULATE_OAUTH", out instance, out requestId);
    internal static bool TryOAuth(string source, string json, out string instance, out int requestId)
        => TryRequest(source, json, "CONNECT_OAUTH", out instance, out requestId);
    internal static bool AllowedAuthorizationUri(string value)
    {
        if (value.Length > 2048 || !Uri.TryCreate(value, UriKind.Absolute, out var uri) || uri.Scheme != "https" || uri.Host != "backboard.railway.com" || !uri.IsDefaultPort || uri.AbsolutePath != "/oauth/auth" || uri.Fragment != "" || uri.UserInfo != "") return false;
        var entries = uri.Query.TrimStart('?').Split('&');
        if (entries.Length != 7) return false;
        var values = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var entry in entries) { var pair = entry.Split('=', 2); if (pair.Length != 2 || !values.TryAdd(System.Net.WebUtility.UrlDecode(pair[0]), System.Net.WebUtility.UrlDecode(pair[1]))) return false; }
        return values.TryGetValue("response_type", out var response) && response == "code" && values.TryGetValue("client_id", out var client) && client == "rlwy_oaci_1Ctdu75q041U6rBfUOjuoPnr" && values.TryGetValue("redirect_uri", out var redirect) && redirect == "http://127.0.0.1:43187/oauth/callback" && values.TryGetValue("scope", out var scope) && scope == "openid project:viewer" && values.TryGetValue("code_challenge_method", out var method) && method == "S256" && values.TryGetValue("state", out var state) && System.Text.RegularExpressions.Regex.IsMatch(state, "^[A-Za-z0-9_-]{43}$") && values.TryGetValue("code_challenge", out var challenge) && System.Text.RegularExpressions.Regex.IsMatch(challenge, "^[A-Za-z0-9_-]{43}$");
    }
    private static bool TryRequest(string source, string json, string allowedType, out string instance, out int requestId)
    {
        instance = ""; requestId = 0;
        if (source != Origin || json.Length > 1024) return false;
        try
        {
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return false;
            var fields = root.EnumerateObject().ToArray();
            if (fields.Length != 3 || fields.Select(p => p.Name).Distinct(StringComparer.Ordinal).Count() != 3) return false;
            if (!root.TryGetProperty("type", out var type) || type.ValueKind != JsonValueKind.String || type.GetString() != allowedType) return false;
            if (!root.TryGetProperty("instanceId", out var id) || id.ValueKind != JsonValueKind.String || id.GetString() is not string value || !Targets.Contains(value)) return false;
            if (!root.TryGetProperty("requestId", out var request) || !request.TryGetInt32(out var number) || number < 1) return false;
            instance = value; requestId = number; return true;
        }
        catch (JsonException) { return false; }
        catch (InvalidOperationException) { return false; }
    }
}
