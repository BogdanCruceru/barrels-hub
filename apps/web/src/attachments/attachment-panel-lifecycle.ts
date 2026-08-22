import { getAttachmentFeatureAvailability } from "./attachment-feature-state";
import { ATTACHMENT_MAX_POLLING_MS, ATTACHMENT_POLL_INTERVAL_MS } from "./attachment-ui-policy";

export interface AttachmentAutoRefreshSnapshot {
  expanded: boolean;
  online: boolean;
  pending: boolean;
  pollingExpired: boolean;
  pollingStartedAt?: number;
  visible: boolean;
}

interface AttachmentAutoRefreshControllerOptions {
  expirePolling(): void;
  now(): number;
  readOnline(): boolean;
  readSnapshot(): AttachmentAutoRefreshSnapshot;
  readVisible(): boolean;
  refresh(): void;
  setOnline(online: boolean): void;
  setVisible(visible: boolean): void;
}

interface AttachmentEventTarget {
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
}

interface AttachmentWindowTarget extends AttachmentEventTarget {
  clearInterval(intervalId: number): void;
  setInterval(handler: () => void, timeout: number): number;
}

export class AttachmentAutoRefreshController {
  private mounted = false;
  private readonly onOffline = (): void => this.updateOnline();
  private readonly onOnline = (): void => this.updateOnline();
  private readonly onVisibilityChange = (): void => this.updateVisibility();
  private pollingIntervalId?: number;
  private targets?: { document: AttachmentEventTarget; window: AttachmentWindowTarget };

  constructor(private readonly options: AttachmentAutoRefreshControllerOptions) {}

  mount(documentTarget: AttachmentEventTarget, windowTarget: AttachmentWindowTarget): void {
    if (this.mounted) return;
    this.mounted = true;
    this.targets = { document: documentTarget, window: windowTarget };
    documentTarget.addEventListener("visibilitychange", this.onVisibilityChange);
    windowTarget.addEventListener("online", this.onOnline);
    windowTarget.addEventListener("offline", this.onOffline);
  }

  unmount(): void {
    if (!this.mounted || !this.targets) return;
    this.targets.document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.targets.window.removeEventListener("online", this.onOnline);
    this.targets.window.removeEventListener("offline", this.onOffline);
    this.stopPolling();
    this.targets = undefined;
    this.mounted = false;
  }

  refreshIfEligible(): boolean {
    if (!this.isEligible()) return false;
    this.options.refresh();
    return true;
  }

  syncPolling(): void {
    if (!this.targets || !this.isEligible()) {
      this.stopPolling();
      return;
    }
    if (this.pollingIntervalId !== undefined) return;
    this.pollingIntervalId = this.targets.window.setInterval(() => {
      if (!this.refreshIfEligible()) this.stopPolling();
    }, ATTACHMENT_POLL_INTERVAL_MS);
  }

  stopPolling(): void {
    if (this.pollingIntervalId === undefined || !this.targets) return;
    this.targets.window.clearInterval(this.pollingIntervalId);
    this.pollingIntervalId = undefined;
  }

  isEligible(): boolean {
    if (!this.mounted || getAttachmentFeatureAvailability() === "disabled") return false;
    const snapshot = this.options.readSnapshot();
    if (
      !snapshot.expanded ||
      !snapshot.pending ||
      snapshot.pollingExpired ||
      !snapshot.visible ||
      !snapshot.online ||
      snapshot.pollingStartedAt === undefined
    ) {
      return false;
    }
    if (this.options.now() - snapshot.pollingStartedAt >= ATTACHMENT_MAX_POLLING_MS) {
      this.options.expirePolling();
      return false;
    }
    return true;
  }

  private updateOnline(): void {
    const previous = this.options.readSnapshot().online;
    const next = this.options.readOnline();
    this.options.setOnline(next);
    if (!previous && next) this.refreshIfEligible();
    this.syncPolling();
  }

  private updateVisibility(): void {
    const previous = this.options.readSnapshot().visible;
    const next = this.options.readVisible();
    this.options.setVisible(next);
    if (!previous && next) this.refreshIfEligible();
    this.syncPolling();
  }
}

export class AttachmentRequestFence {
  private activeGeneration?: number;
  private generation = 0;
  private mounted = false;

  mount(): void {
    this.mounted = true;
  }

  unmount(): void {
    this.mounted = false;
    this.invalidate();
  }

  begin(): number | undefined {
    if (!this.mounted || this.activeGeneration !== undefined) return undefined;
    this.generation += 1;
    this.activeGeneration = this.generation;
    return this.activeGeneration;
  }

  complete(generation: number): void {
    if (this.activeGeneration === generation) this.activeGeneration = undefined;
  }

  invalidate(): void {
    this.generation += 1;
    this.activeGeneration = undefined;
  }

  isCurrent(generation: number): boolean {
    return this.mounted && this.activeGeneration === generation;
  }
}

export async function runFencedAttachmentRequest<T>(input: {
  fence: AttachmentRequestFence;
  isApplicable(): boolean;
  onComplete(): void;
  onError(error: unknown): void;
  onStart(): void;
  onSuccess(value: T): void;
  request(): Promise<T>;
}): Promise<boolean> {
  const generation = input.fence.begin();
  if (generation === undefined) return false;
  input.onStart();
  try {
    const value = await input.request();
    if (input.fence.isCurrent(generation) && input.isApplicable()) {
      input.onSuccess(value);
    }
  } catch (error) {
    if (input.fence.isCurrent(generation) && input.isApplicable()) {
      input.onError(error);
    }
  } finally {
    const shouldComplete = input.fence.isCurrent(generation) && input.isApplicable();
    input.fence.complete(generation);
    if (shouldComplete) input.onComplete();
  }
  return true;
}
