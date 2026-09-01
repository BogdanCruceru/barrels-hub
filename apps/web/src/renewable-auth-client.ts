import type { LoginInput, LoginResult } from "@barrels/contracts";
import { loginRenewable, logoutRenewable, refreshRenewable } from "./api";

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

export class RenewableAuthClient {
  readonly #dependencies: RenewableAuthClientDependencies;
  #renewal: Promise<string> | null = null;
  #revision = 0;
  #token: string | null = null;

  constructor(dependencies: RenewableAuthClientDependencies = defaultDependencies) {
    this.#dependencies = dependencies;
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
    if (this.#revision === revision) this.#token = result.accessToken;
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
    await this.#dependencies.logout();
    if (this.#revision === revision) this.#token = null;
  }

  clear(): void {
    this.#revision += 1;
    this.#token = null;
  }

  async #renew(): Promise<string> {
    if (this.#renewal) return this.#renewal;

    const revision = this.#revision;
    const renewal = this.#dependencies.refresh().then((result) => {
      if (this.#revision === revision) this.#token = result.accessToken;
      return result.accessToken;
    });
    this.#renewal = renewal;
    try {
      return await renewal;
    } finally {
      if (this.#renewal === renewal) this.#renewal = null;
    }
  }
}
