// @vitest-environment jsdom
import {afterEach, expect, it, vi} from "vitest";
import {getAttachmentThumbnail} from "../api";
import {conversationThumbnail} from "./conversation-thumbnail";

vi.mock("../api", () => ({getAttachmentThumbnail: vi.fn()}));
afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks(); });
it("checks the current account on every view and reuses only its private thumbnail bytes", async () => {
  const url = "http://127.0.0.1/synthetic-thumbnail";
  vi.mocked(getAttachmentThumbnail).mockResolvedValue({url, expiresInSeconds:60});
  const get = vi.fn(async () => ({ok:true, headers:new Headers(), blob:async () => new Blob(["tiny"],{type:"image/jpeg"})}));
  vi.stubGlobal("fetch",get);
  const first = await conversationThumbnail("account-A","id");
  expect(first.url).toMatch(/^data:image\/jpeg/);
  expect(await conversationThumbnail("account-A","id")).toEqual(first);
  expect(get).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledWith(url,{credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store"});
  vi.mocked(getAttachmentThumbnail).mockRejectedValueOnce(new Error("revoked"));
  await expect(conversationThumbnail("account-A","id")).rejects.toThrow("revoked");
  await conversationThumbnail("account-B","id");
  expect(get).toHaveBeenCalledTimes(2);
  expect(getAttachmentThumbnail).toHaveBeenCalledTimes(4);
});
