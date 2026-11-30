import {
  Inject,
  Injectable,
  Optional,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { ATTACHMENT_RUNTIME, type AttachmentRuntime } from "./attachment-runtime.provider";
import { drainBounded, jitteredDelay } from "./attachment-worker.utils";
import {CommunicationMediaService} from "../communications/communication-media.service";
import type { ReleaseState } from "../release/release-state";

export const CLEANUP_FIRST_CYCLE_MS = 1_000;
export const CLEANUP_AFTER_SUCCESS_MS = 1_000;
export const CLEANUP_IDLE_MS = 60_000;
export const CLEANUP_ERROR_BACKOFF_MS = [60_000, 300_000, 900_000, 1_800_000, 3_600_000] as const;

@Injectable()
export class AttachmentStagingCleanupWorker
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private release?: ReleaseState;
  attachRelease(release:ReleaseState):void {
    this.release=release;
    release.onStop(()=>{this.stopping=true;if(this.timer)clearTimeout(this.timer);this.timer=undefined;});
  }
  private readonly logger = new Logger(AttachmentStagingCleanupWorker.name);
  private activeCycle?: Promise<void>;
  private consecutiveErrors = 0;
  private readonly random: () => number = Math.random;
  private stopping = false;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(@Inject(ATTACHMENT_RUNTIME) private readonly runtime: AttachmentRuntime,@Optional() private readonly general?:CommunicationMediaService) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.runtime.enabled) return;
    await this.runtime.cleanupService.assertRuntimeReady();
    this.schedule(CLEANUP_FIRST_CYCLE_MS);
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
      void cycle.then(finished,()=>{this.release?.markUnresolved("attachment_cleanup_rejected");finished();});
    }, delayMs);
  }

  private async runCycle(): Promise<void> {
    if (!this.runtime.enabled || this.stopping) return;
    let nextDelay = CLEANUP_IDLE_MS;
    try {
      const general=await this.general?.cleanup();
      const result = await this.runtime.cleanupService.processNext();
      this.consecutiveErrors = 0;
      nextDelay =
        general || result === "COMPLETED"
          ? CLEANUP_AFTER_SUCCESS_MS
          : jitteredDelay(CLEANUP_IDLE_MS, this.random);
    } catch (error) {
      if(this.stopping)this.release?.markUnresolved("attachment_cleanup_failed_during_drain");
      const backoff =
        CLEANUP_ERROR_BACKOFF_MS[
          Math.min(this.consecutiveErrors, CLEANUP_ERROR_BACKOFF_MS.length - 1)
        ] ?? 3_600_000;
      this.consecutiveErrors += 1;
      nextDelay = jitteredDelay(backoff, this.random);
      const code = error instanceof Error ? error.name : "UNKNOWN_ERROR";
      this.logger.error(`Attachment staging cleanup cycle failed (${code}).`);
    } finally {
      if (!this.stopping) this.schedule(nextDelay);
    }
  }
}
