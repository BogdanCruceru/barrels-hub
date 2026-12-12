import { afterEach, expect, it, vi } from "vitest";
import { deleteAiHelpSaved, putAiHelpPreferences, putAiHelpSaved } from "./api";
import { pwaOperations } from "./pwa-update-safety";

afterEach(() => vi.unstubAllGlobals());

it("confirms a preference retry using the receipt of the same account", async () => {
  const signal = new AbortController().signal;
  const preferences = { detail: "short", style: "structured", practicalRecommendations: false, adaptedSuggestions: true } as const;
  const transport = vi.fn().mockRejectedValueOnce(new TypeError("disconnected"))
    .mockResolvedValueOnce(Response.json({ preferences: null })).mockResolvedValueOnce(Response.json({ preferences }));
  vi.stubGlobal("fetch", transport);
  try {
    await expect(putAiHelpPreferences("first-token", "first", preferences, signal)).rejects.toThrow("disconnected");
    expect(pwaOperations.isUncertain("ai-help-preferences/first")).toBe(true);
    await expect(putAiHelpPreferences("second-token", "second", null, signal)).resolves.toEqual({ preferences: null });
    expect(pwaOperations.isUncertain("ai-help-preferences/first")).toBe(true);
    await expect(putAiHelpPreferences("renewed-first-token", "first", preferences, signal)).resolves.toEqual({ preferences });
    expect(pwaOperations.uncertainWrite).toBe(false);
    expect(transport.mock.calls[0]?.[1]).toMatchObject({ method: "PUT", cache: "no-store", body: JSON.stringify({ preferences }) });
    expect(transport.mock.calls[2]?.[1].body).toBe(transport.mock.calls[0]?.[1].body);
  } finally { pwaOperations.confirm("ai-help-preferences/first"); }
});

it("fences an uncertain save until the same saved record is confirmed", async () => {
  const id = "765113cb-66cb-4d53-8567-d70673b5bd68";
  const summary = { id, title: "Analiză", revision: 1, updatedAt: "2026-12-12T10:00:00.000Z",
    expiresAt: "2027-03-12T10:00:00.000Z", expired: false };
  const signal = new AbortController().signal;
  const input = { revision: 0, title: "Analiză", capsules: ["v1.synthetic"] };
  const transport = vi.fn().mockRejectedValueOnce(new TypeError("disconnected")).mockResolvedValueOnce(Response.json(summary));
  vi.stubGlobal("fetch", transport);
  try {
    await expect(putAiHelpSaved("owner", id, input, signal)).rejects.toThrow("disconnected");
    expect(pwaOperations.uncertainWrite).toBe(true);
    await expect(putAiHelpSaved("owner", id, input, signal)).resolves.toEqual(summary);
    expect(pwaOperations.uncertainWrite).toBe(false);
    expect(transport.mock.calls[0]?.[1].body).toBe(transport.mock.calls[1]?.[1].body);
  } finally { pwaOperations.confirm("ai-help-saved/" + id); }
});

it("releases the PWA fence after an authoritative revision conflict", async () => {
  const id = "f8cc9bea-b1c2-48ff-800d-4c7fc3de0c14";
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: "ai_help_saved_revision", message: "Revizie schimbată." },
    { status: 409 })));
  try {
    await expect(deleteAiHelpSaved("owner", id, 1, new AbortController().signal)).rejects.toMatchObject({ status: 409 });
    expect(pwaOperations.uncertainWrite).toBe(false);
  } finally { pwaOperations.confirm("ai-help-saved/" + id); }
});

it("distinguishes a refused save from an earlier uncertain write on the same record", async () => {
  const id = "11b979ae-c9e1-4f2c-8422-a0fe13194558";
  const refused = () => Response.json({ error: "ai_help_saved_turn_withheld", message: "Selecția nu a fost actualizată." }, { status: 409 });
  const transport = vi.fn().mockImplementationOnce(async () => refused()).mockRejectedValueOnce(new TypeError("disconnected"))
    .mockImplementationOnce(async () => refused());
  vi.stubGlobal("fetch", transport);
  const input = { revision: 1, title: "Analiză", capsules: ["v1.synthetic"] };
  const signal = new AbortController().signal;
  try {
    await expect(putAiHelpSaved("owner", id, input, signal)).rejects.toMatchObject({ status: 409 });
    expect(pwaOperations.uncertainWrite).toBe(false);
    await expect(putAiHelpSaved("owner", id, input, signal)).rejects.toThrow("disconnected");
    await expect(putAiHelpSaved("owner", id, input, signal)).rejects.toMatchObject({ status: 409 });
    expect(pwaOperations.uncertainWrite).toBe(true);
  } finally { pwaOperations.confirm("ai-help-saved/" + id); }
});
