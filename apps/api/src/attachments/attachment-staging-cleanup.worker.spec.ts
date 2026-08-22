import { afterEach, describe, expect, it, vi } from "vitest";
import type { AttachmentRuntime } from "./attachment-runtime.provider";
import {
  AttachmentStagingCleanupWorker,
  CLEANUP_AFTER_SUCCESS_MS,
  CLEANUP_ERROR_BACKOFF_MS,
  CLEANUP_FIRST_CYCLE_MS,
  CLEANUP_IDLE_MS,
} from "./attachment-staging-cleanup.worker";

function enabledRuntime(processNext = vi.fn().mockResolvedValue("IDLE")): AttachmentRuntime {
  return {
    cleanupService: {
      assertRuntimeReady: vi.fn().mockResolvedValue(undefined),
      processNext,
    } as never,
    enabled: true,
    processingService: {} as never,
    storage: {} as never,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("AttachmentStagingCleanupWorker", () => {
  it("is inert while disabled and fails safe before timers when v8 is absent", async () => {
    vi.useFakeTimers();
    const disabled = new AttachmentStagingCleanupWorker({ enabled: false });
    await disabled.onApplicationBootstrap();
    expect(vi.getTimerCount()).toBe(0);

    const runtime = enabledRuntime();
    if (!runtime.enabled) return;
    vi.mocked(runtime.cleanupService.assertRuntimeReady).mockRejectedValueOnce(
      new Error("schema v8 absent"),
    );
    const missingSchema = new AttachmentStagingCleanupWorker(runtime);
    await expect(missingSchema.onApplicationBootstrap()).rejects.toThrow("schema v8 absent");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("uses success, idle, and failure schedules without overlapping work", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const processNext = vi
      .fn()
      .mockResolvedValueOnce("COMPLETED")
      .mockResolvedValueOnce("IDLE")
      .mockRejectedValueOnce(new Error("delete failed"));
    const worker = new AttachmentStagingCleanupWorker(enabledRuntime(processNext));

    await worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(CLEANUP_FIRST_CYCLE_MS);
    expect(processNext).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(CLEANUP_AFTER_SUCCESS_MS);
    expect(processNext).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(CLEANUP_IDLE_MS);
    expect(processNext).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(CLEANUP_ERROR_BACKOFF_MS[0] - 1);
    expect(processNext).toHaveBeenCalledTimes(3);

    await worker.onApplicationShutdown();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops new cleanup claims while an active cycle drains", async () => {
    vi.useFakeTimers();
    let release: (() => void) | undefined;
    const active = new Promise<"COMPLETED">((resolve) => {
      release = () => resolve("COMPLETED");
    });
    const processNext = vi.fn().mockReturnValue(active);
    const worker = new AttachmentStagingCleanupWorker(enabledRuntime(processNext));

    await worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(CLEANUP_FIRST_CYCLE_MS);
    expect(processNext).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    release?.();
    await Promise.resolve();
    await worker.onApplicationShutdown();
    expect(processNext).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
