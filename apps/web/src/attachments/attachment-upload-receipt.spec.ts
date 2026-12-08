import { afterEach, expect, it, vi } from "vitest";
import { cancelAttachment, finalizeAttachment } from "../api";
import { attachmentUploadReceipt, pwaOperations } from "../pwa-update-safety";

afterEach(() => vi.unstubAllGlobals());

it.each(["finalize", "cancel"] as const)("releases the exact attachment receipts after a confirmed %s", async action => {
  const attachmentId = crypto.randomUUID();
  const otherId = crypto.randomUUID();
  const sameFile = [attachmentUploadReceipt(attachmentId, "transfer"), attachmentUploadReceipt(attachmentId, "finalize")];
  const differentFile = attachmentUploadReceipt(otherId, "transfer");
  try {
    for (const receipt of [...sameFile, differentFile]) {
      await expect(pwaOperations.run("PUT", () => Promise.reject(new TypeError("synthetic transport loss")), receipt)).rejects.toThrow();
      expect(pwaOperations.isUncertain(receipt)).toBe(true);
    }

    const status = action === "finalize" ? "UPLOADED" : "CANCELLED";
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ id: attachmentId, status })));
    const write = action === "finalize" ? finalizeAttachment : cancelAttachment;
    await expect(write("synthetic-session", attachmentId)).resolves.toMatchObject({ status });
    expect(sameFile.every(receipt => !pwaOperations.isUncertain(receipt))).toBe(true);
    expect(pwaOperations.isUncertain(differentFile)).toBe(true);
  } finally {
    for (const receipt of [...sameFile, differentFile]) pwaOperations.confirm(receipt);
  }
});
