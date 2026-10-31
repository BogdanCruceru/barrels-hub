import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AttachmentProcessingWorker,
  PROCESSING_ERROR_BACKOFF_MS,
  PROCESSING_FIRST_CYCLE_MS,
  PROCESSING_IDLE_MS,
} from "./attachment-processing.worker";
import type { AttachmentRuntime } from "./attachment-runtime.provider";
import { WORKER_DRAIN_TIMEOUT_MS } from "./attachment-worker.utils";
import { ReleaseState } from "../release/release-state";

function enabledRuntime(overrides: Record<string, unknown> = {}): {
  processNext: ReturnType<typeof vi.fn>;
  recoverStaleProcessing: ReturnType<typeof vi.fn>;
  runtime: AttachmentRuntime;
} {
  const processNext = vi.fn().mockResolvedValue({ outcome: "IDLE" });
  const recoverStaleProcessing = vi.fn().mockResolvedValue({ failed: 0, released: 0 });
  return {
    processNext,
    recoverStaleProcessing,
    runtime: {
      cleanupService: {} as never,
      enabled: true,
      processingService: {
        assertRuntimeReady: vi.fn().mockResolvedValue(undefined),
        processNext,
        recoverStaleProcessing,
        ...overrides,
      } as never,
      storage: {} as never,
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("AttachmentProcessingWorker", () => {
  it('stops before claiming after recovery finishes during coordinated drain',async()=>{
    vi.useFakeTimers();let finish!:()=>void;
    const h=enabledRuntime({recoverStaleProcessing:vi.fn(async()=>{await new Promise<void>(resolve=>{finish=resolve;});return {failed:0,released:0};})});
    const state=new ReleaseState(),worker=new AttachmentProcessingWorker(h.runtime);worker.attachRelease(state);
    await worker.onApplicationBootstrap();await vi.advanceTimersByTimeAsync(PROCESSING_FIRST_CYCLE_MS);
    state.beginDrain();finish();await vi.advanceTimersByTimeAsync(0);
    expect(h.processNext).not.toHaveBeenCalled();expect(await state.drain(0)).toMatchObject({status:'COMPLETE'});
    expect(vi.getTimerCount()).toBe(0);await worker.onApplicationShutdown();
  });
  it("is completely inert when attachments are disabled", async () => {
    vi.useFakeTimers();
    const worker = new AttachmentProcessingWorker({ enabled: false });

    await worker.onApplicationBootstrap();
    expect(vi.getTimerCount()).toBe(0);
    await worker.onApplicationShutdown();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("fails startup before scheduling when schema v8 is absent", async () => {
    vi.useFakeTimers();
    const assertRuntimeReady = vi.fn().mockRejectedValue(new Error("schema v8 absent"));
    const { runtime } = enabledRuntime({ assertRuntimeReady });
    const worker = new AttachmentProcessingWorker(runtime);

    await expect(worker.onApplicationBootstrap()).rejects.toThrow("schema v8 absent");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("runs recovery on the first cycle and schedules idle work without a busy loop", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-21T10:00:00.000Z"));
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const { processNext, recoverStaleProcessing, runtime } = enabledRuntime();
    const worker = new AttachmentProcessingWorker(runtime);

    await worker.onApplicationBootstrap();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(PROCESSING_FIRST_CYCLE_MS);
    expect(recoverStaleProcessing).toHaveBeenCalledTimes(1);
    expect(processNext).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(PROCESSING_IDLE_MS - 1);
    expect(processNext).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(processNext).toHaveBeenCalledTimes(2);
    expect(recoverStaleProcessing).toHaveBeenCalledTimes(1);

    await worker.onApplicationShutdown();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("never starts a second local job while one cycle is active", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    let release: (() => void) | undefined;
    const active = new Promise<{ outcome: "AVAILABLE" }>((resolve) => {
      release = () => resolve({ outcome: "AVAILABLE" });
    });
    const processNext = vi.fn().mockReturnValue(active);
    const { runtime } = enabledRuntime({ processNext });
    const worker = new AttachmentProcessingWorker(runtime);

    await worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(PROCESSING_FIRST_CYCLE_MS);
    expect(processNext).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(PROCESSING_IDLE_MS * 10);
    expect(processNext).toHaveBeenCalledTimes(1);
    release?.();
    await Promise.resolve();
    await worker.onApplicationShutdown();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("uses the first error backoff and bounds shutdown drain", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const failedProcessNext = vi.fn().mockRejectedValue(new Error("failure"));
    const first = enabledRuntime({ processNext: failedProcessNext });
    const failedWorker = new AttachmentProcessingWorker(first.runtime);
    await failedWorker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(PROCESSING_FIRST_CYCLE_MS);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(PROCESSING_ERROR_BACKOFF_MS[0] - 1);
    expect(failedProcessNext).toHaveBeenCalledTimes(1);
    await failedWorker.onApplicationShutdown();

    let release: (() => void) | undefined;
    const neverUntilReleased = new Promise<{ outcome: "AVAILABLE" }>((resolve) => {
      release = () => resolve({ outcome: "AVAILABLE" });
    });
    const blockedProcessNext = vi.fn().mockReturnValue(neverUntilReleased);
    const blocked = enabledRuntime({ processNext: blockedProcessNext });
    const blockedWorker = new AttachmentProcessingWorker(blocked.runtime);
    await blockedWorker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(PROCESSING_FIRST_CYCLE_MS);
    const shutdown = expect(blockedWorker.onApplicationShutdown()).rejects.toThrow("INCOMPLETE");
    await vi.advanceTimersByTimeAsync(WORKER_DRAIN_TIMEOUT_MS);
    await shutdown;
    expect(vi.getTimerCount()).toBe(0);
    release?.();
    await Promise.resolve();
    expect(blockedProcessNext).toHaveBeenCalledTimes(1);
  });
});
