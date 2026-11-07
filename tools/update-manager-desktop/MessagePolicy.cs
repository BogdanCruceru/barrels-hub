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
