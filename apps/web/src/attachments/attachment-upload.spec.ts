// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DirectUploadError, uploadFileToSignedUrl } from "./attachment-upload";

class MockXMLHttpRequest extends EventTarget {
  static instances: MockXMLHttpRequest[] = [];

  readonly headers = new Map<string, string>();
  readonly upload = new EventTarget();
  body?: Document | XMLHttpRequestBodyInit | null;
  method?: string;
  status = 0;
  timeout = 0;
  url?: string;
  withCredentials = true;
  abortCalls = 0;

  constructor() {
    super();
    MockXMLHttpRequest.instances.push(this);
  }

  abort(): void {
    this.abortCalls += 1;
    this.dispatchEvent(new Event("abort"));
  }

  open(method: string, url: string): void {
    this.method = method;
    this.url = url;
  }

  send(body?: Document | XMLHttpRequestBodyInit | null): void {
    this.body = body;
  }

  setRequestHeader(name: string, value: string): void {
    this.headers.set(name.toLowerCase(), value);
  }
}

function currentXhr(): MockXMLHttpRequest {
  const xhr = MockXMLHttpRequest.instances.at(-1);
  if (!xhr) throw new Error("XHR was not created.");
  return xhr;
}

function errorCode(error: unknown): string | undefined {
  return error instanceof DirectUploadError ? error.code : undefined;
}

describe("direct signed Storage upload", () => {
  beforeEach(() => {
    MockXMLHttpRequest.instances = [];
    vi.stubGlobal("XMLHttpRequest", MockXMLHttpRequest);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("uses an isolated credential-free PUT and neither fetch nor browser storage", async () => {
    const fetchSpy = vi.fn();
    const logSpy = vi.spyOn(console, "log");
    vi.stubGlobal("fetch", fetchSpy);
    localStorage.clear();
    sessionStorage.clear();
    const signedUrl = "https://storage.invalid/signed-sensitive-value";
    const upload = uploadFileToSignedUrl({
      file: new File(["jpeg"], "test.jpg", { type: "image/jpeg" }),
      url: signedUrl,
    });
    const xhr = currentXhr();

    expect(xhr.method).toBe("PUT");
    expect(xhr.headers.has("authorization")).toBe(false);
    expect(xhr.withCredentials).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(logSpy).not.toHaveBeenCalled();

    xhr.status = 200;
    xhr.dispatchEvent(new Event("load"));
    await expect(upload).resolves.toBeUndefined();
    logSpy.mockRestore();
  });

  it("reports computable and indeterminate progress", async () => {
    const onProgress = vi.fn();
    const upload = uploadFileToSignedUrl({
      file: new File(["jpeg"], "test.jpg", { type: "image/jpeg" }),
      onProgress,
      url: "https://storage.invalid/signed",
    });
    const xhr = currentXhr();
    xhr.upload.dispatchEvent(
      new ProgressEvent("progress", { lengthComputable: true, loaded: 5, total: 10 }),
    );
    xhr.upload.dispatchEvent(new ProgressEvent("progress", { loaded: 6 }));
    expect(onProgress).toHaveBeenNthCalledWith(1, {
      loadedBytes: 5,
      percent: 50,
      totalBytes: 10,
    });
    expect(onProgress).toHaveBeenNthCalledWith(2, { loadedBytes: 6 });
    xhr.status = 204;
    xhr.dispatchEvent(new Event("load"));
    await upload;
  });

  it("accepts only 2xx completion", async () => {
    const upload = uploadFileToSignedUrl({
      file: new File(["jpeg"], "test.jpg"),
      url: "https://storage.invalid/signed",
    });
    const xhr = currentXhr();
    xhr.status = 403;
    xhr.dispatchEvent(new Event("load"));
    await expect(upload).rejects.toSatisfy(
      (error: unknown) => errorCode(error) === "UPLOAD_HTTP_FAILED",
    );
  });

  it.each([
    ["error", "UPLOAD_NETWORK_FAILED"],
    ["timeout", "UPLOAD_TIMED_OUT"],
    ["abort", "UPLOAD_ABORTED"],
  ] as const)("maps %s without provider details", async (event, expectedCode) => {
    const upload = uploadFileToSignedUrl({
      file: new File(["jpeg"], "test.jpg"),
      url: "https://storage.invalid/signed",
    });
    currentXhr().dispatchEvent(new Event(event));
    await expect(upload).rejects.toSatisfy((error: unknown) => errorCode(error) === expectedCode);
  });

  it("aborts through the caller signal", async () => {
    const controller = new AbortController();
    const upload = uploadFileToSignedUrl({
      file: new File(["jpeg"], "test.jpg"),
      signal: controller.signal,
      url: "https://storage.invalid/signed",
    });
    controller.abort();
    expect(currentXhr().abortCalls).toBe(1);
    await expect(upload).rejects.toSatisfy(
      (error: unknown) => errorCode(error) === "UPLOAD_ABORTED",
    );
  });
});
