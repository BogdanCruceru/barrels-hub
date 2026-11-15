import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { PROCESSING_RECOVERY_INTERVAL_SECONDS } from "./attachment-processing.policy";
import { ATTACHMENT_RUNTIME, type AttachmentRuntime } from "./attachment-runtime.provider";
import { drainBounded, jitteredDelay } from "./attachment-worker.utils";
import { safeReleaseErrorCode, type ReleaseState } from "../release/release-state";

export const PROCESSING_FIRST_CYCLE_MS = 1_000;
export const PROCESSING_AFTER_JOB_MS = 1_000;
export const PROCESSING_IDLE_MS = 10_000;
export const PROCESSING_ERROR_BACKOFF_MS = [30_000, 60_000, 120_000, 240_000, 300_000] as const;

@Injectable()
export class AttachmentProcessingWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private release?: ReleaseState;
  attachRelease(release:ReleaseState):void {
    this.release=release;
    release.onStop(()=>{this.stopping=true;if(this.timer)clearTimeout(this.timer);this.timer=undefined;});
  }
  private readonly logger = new Logger(AttachmentProcessingWorker.name);
  private activeCycle?: Promise<void>;
  private consecutiveErrors = 0;
  private nextRecoveryAt = 0;
  private readonly random: () => number = Math.random;
  private readonly clock: () => number = Date.now;
  private stopping = false;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(@Inject(ATTACHMENT_RUNTIME) private readonly runtime: AttachmentRuntime) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.runtime.enabled) return;
    await this.runtime.processingService.assertRuntimeReady();
    this.schedule(PROCESSING_FIRST_CYCLE_MS);
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    await drainBounded(this.activeCycle);
  }

  private schedule(delayMs: number): void {
    if (this.stopping || !this.runtime.enabled) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (this.stopping) return;
      const cycle = this.release ? this.release.work(()=>this.runCycle()) : this.runCycle();
      this.activeCycle = cycle;
      const finished=() => {
        if (this.activeCycle === cycle) this.activeCycle = undefined;
      };
      void cycle.then(finished,()=>{this.release?.markUnresolved("attachment_cycle_rejected");finished();});
    }, delayMs);
  }

  private async runCycle(): Promise<void> {
    if (!this.runtime.enabled || this.stopping) return;
    let nextDelay = PROCESSING_IDLE_MS;
    let phase: "recover_stale" | "process_next" = "process_next";
    try {
      const now = this.clock();
      if (now >= this.nextRecoveryAt) {
        phase = "recover_stale";
        await this.runtime.processingService.recoverStaleProcessing();
        this.nextRecoveryAt =
          now + jitteredDelay(PROCESSING_RECOVERY_INTERVAL_SECONDS * 1_000, this.random);
      }
      if (this.stopping) return;
      phase = "process_next";
      const result = await this.runtime.processingService.processNext();
      this.consecutiveErrors = 0;
      nextDelay =
        result.outcome === "IDLE" || result.outcome === "ALREADY_RUNNING"
          ? jitteredDelay(PROCESSING_IDLE_MS, this.random)
          : PROCESSING_AFTER_JOB_MS;
      if (
        result.outcome === "INVARIANT_CONFLICT" ||
        result.outcome === "STALE" ||
        result.outcome === "TRANSITION_UNRESOLVED"
      ) {
        this.logger.warn(`Attachment processing completed with ${result.outcome}.`);
        if(result.outcome!=="STALE")this.release?.markUnresolved("attachment_transition_unresolved");
      }
    } catch (error) {
      if(this.stopping)this.release?.markUnresolved("attachment_cycle_failed_during_drain");
      const backoff =
        PROCESSING_ERROR_BACKOFF_MS[
          Math.min(this.consecutiveErrors, PROCESSING_ERROR_BACKOFF_MS.length - 1)
        ] ?? 300_000;
      this.consecutiveErrors += 1;
      nextDelay = jitteredDelay(backoff, this.random);
      this.logger.error({
        event: "attachment_processing_cycle_failed", phase, code: safeReleaseErrorCode(error),
      });
    } finally {
      if (!this.stopping) this.schedule(nextDelay);
    }
  }
}
