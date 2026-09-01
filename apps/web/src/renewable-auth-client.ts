import type { LoginInput, LoginResult } from "@barrels/contracts";
import { ApiError, loginRenewable, logoutRenewable, refreshRenewable } from "./api";
import { RenewableAuthCoordinator } from "./renewable-auth-coordinator";

interface RenewableAuthClientDependencies {
  login(input: LoginInput): Promise<LoginResult>;
  logout(): Promise<void>;
  refresh(): Promise<{ accessToken: string }>;
}

const defaultDependencies: RenewableAuthClientDependencies = {
  login: loginRenewable,
  logout: logoutRenewable,
  refresh: refreshRenewable,
};

interface RenewableAuthClientOptions {
  coordinator?: RenewableAuthCoordinator;
  coordinatorFactory?: () => RenewableAuthCoordinator;
}

interface PeerSessionHandlers {
  invalidated(): void;
  token(token: string): void;
}

export class RenewableAuthClient {
  readonly #dependencies: RenewableAuthClientDependencies;
  readonly #coordinatorFactory: () => RenewableAuthCoordinator;
  #coordinator: RenewableAuthCoordinator | null = null;
  #peerHandlers: PeerSessionHandlers | null = null;
  #renewal: Promise<string> | null = null;
  #revision = 0;
  #token: string | null = null;

  constructor(
    dependencies: RenewableAuthClientDependencies = defaultDependencies,
    options: RenewableAuthClientOptions = {},
  ) {
    this.#dependencies = dependencies;
    this.#coordinatorFactory =
      options.coordinatorFactory ?? (() => new RenewableAuthCoordinator());
    if (options.coordinator) this.#attachCoordinator(options.coordinator);
  }

  get token(): string | null {
    return this.#token;
  }

  adoptToken(token: string): void {
    this.#revision += 1;
    this.#token = token;
  }

  async bootstrap(): Promise<string> {
    return this.#renew();
  }

  async login(input: LoginInput): Promise<LoginResult> {
    const revision = ++this.#revision;
    const result = await this.#dependencies.login(input);
    if (this.#revision === revision) {
      this.#token = result.accessToken;
      this.#ensureCoordinator().publishRefreshSuccess(result.accessToken);
    }
    return result;
  }

  async renewRejectedToken(rejectedToken: string): Promise<string | null> {
    if (this.#token !== rejectedToken) return this.#token;
    return this.#renew();
  }

  async logout(): Promise<void> {
    const pendingRenewal = this.#renewal;
    if (pendingRenewal) {
      try {
        await pendingRenewal;
      } catch {
        // Logout still gets a chance to clear or revoke the browser credential.
      }
    }

    const revision = ++this.#revision;
    const coordinator = this.#ensureCoordinator();
    await coordinator.runExclusive(() => this.#dependencies.logout());
    if (this.#revision === revision) this.#token = null;
    coordinator.invalidate();
  }

  clear(): void {
    this.#revision += 1;
    this.#token = null;
    this.#coordinator?.clearLocalState();
  }

  invalidate(): void {
    this.clear();
    this.#ensureCoordinator().invalidate();
  }

  setPeerSessionHandlers(handlers: PeerSessionHandlers): () => void {
    this.#peerHandlers = handlers;
    return () => {
      if (this.#peerHandlers === handlers) this.#peerHandlers = null;
    };
  }

  dispose(): void {
    this.#coordinator?.dispose();
    this.#coordinator = null;
    this.#peerHandlers = null;
  }

  async #renew(): Promise<string> {
    if (this.#renewal) return this.#renewal;

    const revision = this.#revision;
    const coordinator = this.#ensureCoordinator();
    const renewal = coordinator
      .coordinateRefresh(async () => (await this.#dependencies.refresh()).accessToken)
      .then((accessToken) => {
        if (this.#revision === revision) this.#token = accessToken;
        return accessToken;
      })
      .catch((error: unknown) => {
        if (
          error instanceof ApiError &&
          error.status === 401 &&
          error.stableCode === "auth_invalid"
        ) {
          this.invalidate();
        }
        throw error;
      });
    this.#renewal = renewal;
    try {
      return await renewal;
    } finally {
      if (this.#renewal === renewal) this.#renewal = null;
    }
  }

  #ensureCoordinator(): RenewableAuthCoordinator {
    if (!this.#coordinator) this.#attachCoordinator(this.#coordinatorFactory());
    return this.#coordinator as RenewableAuthCoordinator;
  }

  #attachCoordinator(coordinator: RenewableAuthCoordinator): void {
    this.#coordinator = coordinator;
    coordinator.onToken((token) => {
      this.#token = token;
      this.#peerHandlers?.token(token);
    });
    coordinator.onInvalidated(() => {
      this.#revision += 1;
      this.#token = null;
      this.#peerHandlers?.invalidated();
    });
  }
}
