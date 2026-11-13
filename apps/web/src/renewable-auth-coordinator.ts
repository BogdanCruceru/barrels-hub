const CHANNEL_NAME = "barrels.renewable-auth.v1";
const LOCK_NAME = "barrels.renewable-auth.session";
const MESSAGE_VERSION = 1;
const DEFAULT_CONFLICT_WAIT_MS = 750;
const DEFAULT_LOCK_HANDOFF_WAIT_MS = 25;

interface ChannelMessageEvent {
  data: unknown;
}

export interface RenewableAuthChannel {
  addEventListener(type: "message", listener: (event: ChannelMessageEvent) => void): void;
  close(): void;
  postMessage(message: unknown): void;
  removeEventListener(type: "message", listener: (event: ChannelMessageEvent) => void): void;
}

export interface RenewableAuthLockManager {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>;
}

interface RefreshSucceededMessage {
  accessToken: string;
  generation: number;
  senderId: string;
  type: "refresh_succeeded";
  version: 1;
}

interface SessionInvalidatedMessage {
  generation: number;
  senderId: string;
  sessionId: string | null;
  type: "session_invalidated";
  version: 1;
}

type CoordinatorMessage = RefreshSucceededMessage | SessionInvalidatedMessage;

interface PeerWaiter {
  afterRevision: number;
  resolve(token: string | null): void;
  timer: ReturnType<typeof setTimeout>;
}

export interface RenewableAuthCoordinatorOptions {
  channel?: RenewableAuthChannel | null;
  conflictWaitMs?: number;
  lockHandoffWaitMs?: number;
  locks?: RenewableAuthLockManager | null;
  senderId?: string;
}

export class RenewableAuthSessionInvalidatedError extends Error {
  constructor() {
    super("The renewable browser session was invalidated in another tab.");
    this.name = "RenewableAuthSessionInvalidatedError";
  }
}

function defaultChannel(): RenewableAuthChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  try {
    return new BroadcastChannel(CHANNEL_NAME);
  } catch {
    return null;
  }
}

function defaultLocks(): RenewableAuthLockManager | null {
  if (typeof navigator === "undefined") return null;
  try {
    const candidate = navigator as Navigator & { locks?: RenewableAuthLockManager };
    return candidate.locks ?? null;
  } catch {
    return null;
  }
}

function defaultSenderId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const actual = Object.keys(value).sort();
  return actual.length === keys.length && actual.every((key, index) => key === keys[index]);
}

function isSessionId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

function sessionIdFromAccessToken(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 8192) return null;
  const parts = value.split(".");
  if (parts.length !== 3 || parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) return null;
  const encodedPayloadPart = parts[1];
  if (!encodedPayloadPart) return null;
  try {
    const encodedPayload = encodedPayloadPart.replace(/-/g, "+").replace(/_/g, "/");
    const padding = "=".repeat((4 - (encodedPayload.length % 4)) % 4);
    const payload: unknown = JSON.parse(atob(`${encodedPayload}${padding}`));
    if (!isPlainObject(payload) || !isSessionId(payload.sid)) return null;
    return payload.sid;
  } catch {
    return null;
  }
}

function parseMessage(value: unknown): CoordinatorMessage | null {
  if (!isPlainObject(value)) return null;
  if (
    value.version !== MESSAGE_VERSION ||
    typeof value.senderId !== "string" ||
    value.senderId.length === 0 ||
    value.senderId.length > 128 ||
    !Number.isSafeInteger(value.generation) ||
    (value.generation as number) < 1
  ) {
    return null;
  }

  if (value.type === "session_invalidated") {
    return (value.sessionId === null || isSessionId(value.sessionId)) &&
      hasExactKeys(value, ["generation", "senderId", "sessionId", "type", "version"])
      ? (value as unknown as SessionInvalidatedMessage)
      : null;
  }
  if (value.type === "refresh_succeeded" && sessionIdFromAccessToken(value.accessToken)) {
    return hasExactKeys(value, ["accessToken", "generation", "senderId", "type", "version"])
      ? (value as unknown as RefreshSucceededMessage)
      : null;
  }
  return null;
}

function isRefreshConflict(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { stableCode?: unknown; status?: unknown };
  return candidate.status === 409 && candidate.stableCode === "auth_refresh_conflict";
}

export class RenewableAuthCoordinator {
  readonly #channel: RenewableAuthChannel | null;
  readonly #conflictWaitMs: number;
  readonly #invalidationListeners = new Set<() => void>();
  readonly #invalidatedSessionIds = new Set<string>();
  readonly #lastGenerationBySender = new Map<string, number>();
  readonly #locks: RenewableAuthLockManager | null;
  readonly #lockHandoffWaitMs: number;
  readonly #senderId: string;
  readonly #tokenListeners = new Set<(token: string) => void>();
  readonly #waiters = new Set<PeerWaiter>();
  #disposed = false;
  #generation = 0;
  #invalidated = false;
  #lifecycleRevision = 0;
  #peerRevision = 0;
  #peerToken: string | null = null;
  #sessionId: string | null = null;

  constructor(options: RenewableAuthCoordinatorOptions = {}) {
    this.#channel = "channel" in options ? (options.channel ?? null) : defaultChannel();
    this.#locks = "locks" in options ? (options.locks ?? null) : defaultLocks();
    this.#senderId = options.senderId ?? defaultSenderId();
    this.#conflictWaitMs = Math.max(0, options.conflictWaitMs ?? DEFAULT_CONFLICT_WAIT_MS);
    this.#lockHandoffWaitMs = Math.max(
      0,
      options.lockHandoffWaitMs ?? DEFAULT_LOCK_HANDOFF_WAIT_MS,
    );
    this.#channel?.addEventListener("message", this.#receiveMessage);
  }

  onInvalidated(listener: () => void): () => void {
    this.#invalidationListeners.add(listener);
    return () => this.#invalidationListeners.delete(listener);
  }

  onToken(listener: (token: string) => void): () => void {
    this.#tokenListeners.add(listener);
    return () => this.#tokenListeners.delete(listener);
  }

  async coordinateRefresh(refresh: () => Promise<string>): Promise<string> {
    const observedPeerRevision = this.#peerRevision;
    const observedLifecycleRevision = this.#lifecycleRevision;
    return this.runExclusive(async () => {
      if (this.#invalidated) throw new RenewableAuthSessionInvalidatedError();

      let peerToken = this.#newerPeerToken(observedPeerRevision);
      if (!peerToken && this.#locks && this.#channel) {
        peerToken = await this.#waitForPeerToken(observedPeerRevision, this.#lockHandoffWaitMs);
      }
      if (this.#invalidated || this.#lifecycleRevision !== observedLifecycleRevision) {
        throw new RenewableAuthSessionInvalidatedError();
      }
      if (peerToken) return peerToken;

      try {
        const token = await refresh();
        if (this.#invalidated || this.#lifecycleRevision !== observedLifecycleRevision) {
          throw new RenewableAuthSessionInvalidatedError();
        }
        this.publishRefreshSuccess(token);
        return token;
      } catch (error) {
        if (!isRefreshConflict(error)) throw error;
        const recoveredPeerToken = await this.#waitForPeerToken(
          observedPeerRevision,
          this.#conflictWaitMs,
        );
        if (this.#invalidated || this.#lifecycleRevision !== observedLifecycleRevision) {
          throw new RenewableAuthSessionInvalidatedError();
        }
        if (recoveredPeerToken) return recoveredPeerToken;
        throw error;
      }
    });
  }

  async runExclusive<T>(operation: () => Promise<T>): Promise<T> {
    if (!this.#locks) return operation();

    let operationStarted = false;
    try {
      return await this.#locks.request(LOCK_NAME, () => {
        operationStarted = true;
        return operation();
      });
    } catch (error) {
      if (operationStarted) throw error;
      return operation();
    }
  }

  publishRefreshSuccess(token: string): void {
    const sessionId = sessionIdFromAccessToken(token);
    if (!sessionId || this.#invalidatedSessionIds.has(sessionId)) return;
    this.#invalidated = false;
    this.#sessionId = sessionId;
    this.#post({
      accessToken: token,
      generation: ++this.#generation,
      senderId: this.#senderId,
      type: "refresh_succeeded",
      version: MESSAGE_VERSION,
    });
  }

  invalidate(): void {
    const invalidatedSessionId = this.#sessionId;
    if (invalidatedSessionId) this.#rememberInvalidatedSession(invalidatedSessionId);
    this.#sessionId = null;
    this.#applyInvalidation(false);
    this.#post({
      generation: ++this.#generation,
      senderId: this.#senderId,
      sessionId: invalidatedSessionId,
      type: "session_invalidated",
      version: MESSAGE_VERSION,
    });
  }

  clearLocalState(): void {
    this.#peerToken = null;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#channel?.removeEventListener("message", this.#receiveMessage);
    this.#channel?.close();
    for (const waiter of this.#waiters) {
      clearTimeout(waiter.timer);
      waiter.resolve(null);
    }
    this.#waiters.clear();
    this.#tokenListeners.clear();
    this.#invalidationListeners.clear();
  }

  #newerPeerToken(afterRevision: number): string | null {
    return this.#peerRevision > afterRevision ? this.#peerToken : null;
  }

  #waitForPeerToken(afterRevision: number, waitMs: number): Promise<string | null> {
    if (this.#invalidated) return Promise.resolve(null);
    const existing = this.#newerPeerToken(afterRevision);
    if (existing) return Promise.resolve(existing);

    return new Promise((resolve) => {
      const waiter: PeerWaiter = {
        afterRevision,
        resolve: (token) => {
          clearTimeout(waiter.timer);
          this.#waiters.delete(waiter);
          resolve(token);
        },
        timer: setTimeout(() => waiter.resolve(null), waitMs),
      };
      this.#waiters.add(waiter);
    });
  }

  #applyInvalidation(notify: boolean): void {
    this.#invalidated = true;
    this.#lifecycleRevision += 1;
    this.#peerToken = null;
    for (const waiter of [...this.#waiters]) waiter.resolve(null);
    if (notify) {
      for (const listener of this.#invalidationListeners) listener();
    }
  }

  #rememberInvalidatedSession(sessionId: string): void {
    this.#invalidatedSessionIds.add(sessionId);
  }

  #post(message: CoordinatorMessage): void {
    if (this.#disposed) return;
    this.#channel?.postMessage(message);
  }

  #receiveMessage = (event: ChannelMessageEvent): void => {
    if (this.#disposed) return;
    const message = parseMessage(event.data);
    if (!message || message.senderId === this.#senderId) return;

    const lastGeneration = this.#lastGenerationBySender.get(message.senderId) ?? 0;
    if (message.generation <= lastGeneration) return;
    this.#lastGenerationBySender.set(message.senderId, message.generation);

    if (message.type === "session_invalidated") {
      if (message.sessionId) {
        this.#rememberInvalidatedSession(message.sessionId);
        if (this.#sessionId && message.sessionId !== this.#sessionId) return;
      }
      this.#sessionId = null;
      this.#applyInvalidation(true);
      return;
    }
    const sessionId = sessionIdFromAccessToken(message.accessToken);
    if (!sessionId || this.#invalidatedSessionIds.has(sessionId)) return;
    if (this.#invalidated && this.#invalidatedSessionIds.size === 0) return;

    this.#invalidated = false;
    this.#sessionId = sessionId;
    this.#peerRevision += 1;
    this.#peerToken = message.accessToken;
    for (const waiter of [...this.#waiters]) {
      if (this.#peerRevision > waiter.afterRevision) waiter.resolve(message.accessToken);
    }
    for (const listener of this.#tokenListeners) listener(message.accessToken);
  };
}
