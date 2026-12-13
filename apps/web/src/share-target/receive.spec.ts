import { beforeEach, describe, expect, it, vi } from "vitest";
import { receiveSharedFiles } from "./receive";
import { readShareOwner, storeSharedBatch } from "./inbox";
import { shareFilesField } from "./protocol";

vi.mock("./inbox", () => ({ readShareOwner: vi.fn(), storeSharedBatch: vi.fn() }));
const owner = { userId: "test-user", epoch: "test-epoch" };
const importId = "35778fc7-b413-4102-869d-f62783d39d50";
const jpg = new File(["photo"], "local.jpg", { type: "image/jpeg" });
const pdf = new File(["%PDF"], "manual.pdf", { type: "application/pdf" });

function multipart(...files: File[]) {
  const form = new FormData();
  for (const file of files) form.append(shareFilesField, file);
  return new Request("https://example.test/share-target", { method: "POST", body: form });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(readShareOwner).mockResolvedValue(owner);
  vi.mocked(storeSharedBatch).mockResolvedValue({ id: importId });
});

describe("multipart share intake", () => {
  it.each([[jpg], [jpg, jpg], [pdf], [jpg, pdf]])("stages the accepted files for the captured account", async (...files) => {
    expect(await receiveSharedFiles(multipart(...files))).toEqual({ id: importId });
    const [capturedOwner, accepted, rejects] = vi.mocked(storeSharedBatch).mock.calls[0]!;
    expect(capturedOwner).toEqual(owner);
    expect(accepted.map(file => file.name)).toEqual(files.map(file => file.name));
    expect(rejects).toBe(0);
  });

  it("reports excluded files while retaining other valid files", async () => {
    const audio = new File(["data"], "sample.mp3", { type: "audio/mpeg" });
    const oversized = new File([new Uint8Array(10 * 1024 * 1024 + 1)], "large.pdf", { type: "application/pdf" });
    expect(await receiveSharedFiles(multipart(pdf, audio, oversized))).toEqual({ id: importId });
    expect(vi.mocked(storeSharedBatch).mock.calls[0]?.[2]).toBe(2);
  });

  it("rejects empty or unsupported shares", async () => {
    const video = new File(["data"], "clip.mp4", { type: "video/mp4" });
    expect(await receiveSharedFiles(multipart(video))).toEqual({ error: "format" });
    expect(await receiveSharedFiles(multipart())).toEqual({ error: "format" });
    expect(storeSharedBatch).not.toHaveBeenCalled();
  });

  it("rejects shares beyond the file-count or batch-byte limit", async () => {
    expect(await receiveSharedFiles(multipart(...Array<File>(11).fill(jpg)))).toEqual({ error: "limit" });
    const large = new File([new Uint8Array(9 * 1024 * 1024)], "large.pdf", { type: "application/pdf" });
    expect(await receiveSharedFiles(multipart(...Array<File>(5).fill(large)))).toEqual({ error: "limit" });
    expect(storeSharedBatch).not.toHaveBeenCalled();
  });

  it("does not read the file body when there is no verified owner", async () => {
    vi.mocked(readShareOwner).mockResolvedValue({ userId: null, epoch: "retired" });
    const request = multipart(pdf);
    expect(await receiveSharedFiles(request)).toEqual({ error: "session" });
    expect(request.bodyUsed).toBe(false);
    expect(storeSharedBatch).not.toHaveBeenCalled();
  });

  it("propagates a session change detected at the atomic store", async () => {
    vi.mocked(storeSharedBatch).mockResolvedValue({ error: "session" });
    expect(await receiveSharedFiles(multipart(pdf))).toEqual({ error: "session" });
  });
});
