import { pwaOperations } from "../pwa-update-safety";

export type DirectUploadErrorCode =
  | "UPLOAD_ABORTED"
  | "UPLOAD_HTTP_FAILED"
  | "UPLOAD_NETWORK_FAILED"
  | "UPLOAD_TIMED_OUT";

export class DirectUploadError extends Error {
  constructor(readonly code: DirectUploadErrorCode) {
    super("Fotografia nu a putut fi încărcată.");
    this.name = "DirectUploadError";
  }
}

export interface UploadProgress {
  loadedBytes: number;
  percent?: number;
  totalBytes?: number;
}

export interface DirectUploadInput {
  file: File;
  onProgress?: (progress: UploadProgress) => void;
  receipt?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  url: string;
}

export function uploadFileToSignedUrl({
  file,
  onProgress,
  receipt,
  signal,
  timeoutMs = 120_000,
  url,
}: DirectUploadInput): Promise<void> {
  return pwaOperations.run("PUT", () => new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let settled = false;

    const settle = (operation: () => void): void => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", abort);
      operation();
    };
    const fail = (code: DirectUploadErrorCode): void =>
      settle(() => reject(new DirectUploadError(code)));
    const abort = (): void => xhr.abort();

    if (signal?.aborted) {
      fail("UPLOAD_ABORTED");
      return;
    }

    xhr.open("PUT", url, true);
    xhr.withCredentials = false;
    xhr.timeout = timeoutMs;
    xhr.upload.addEventListener("progress", (event) => {
      if (!onProgress || settled) return;
      if (!event.lengthComputable || event.total <= 0) {
        onProgress({ loadedBytes: event.loaded });
        return;
      }
      onProgress({
        loadedBytes: event.loaded,
        percent: Math.min(100, Math.round((event.loaded / event.total) * 100)),
        totalBytes: event.total,
      });
    });
    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        settle(resolve);
        return;
      }
      fail("UPLOAD_HTTP_FAILED");
    });
    xhr.addEventListener("error", () => fail("UPLOAD_NETWORK_FAILED"));
    xhr.addEventListener("abort", () => fail("UPLOAD_ABORTED"));
    xhr.addEventListener("timeout", () => fail("UPLOAD_TIMED_OUT"));
    signal?.addEventListener("abort", abort, { once: true });
    xhr.send(file);
  }), receipt);
}
