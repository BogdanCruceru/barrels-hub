import { createECDH, randomBytes, randomUUID } from "node:crypto";
import { maxActivePushSubscriptionsPerUser as limit, type AuthPrincipal, type DirectoryUserDto } from "@barrels/contracts";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IdentityService } from "../auth/identity.service";
import { PushSubscriptionsRepository } from "./push-subscriptions.repository";
import { PushService } from "./push.service";

const firstUserId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102";
const secondUserId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103";
const inactiveUserId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4199";
const publicKey = createECDH("prime256v1").generateKeys().toString("base64url");
const subscriptionPublicKey = createECDH("prime256v1").generateKeys().toString("base64url");
const authKey = randomBytes(16).toString("base64url");

function principal(userId = firstUserId): AuthPrincipal {
  return {
    displayName: "Push Test",
    locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
    roles: ["STAFF"],
    userId,
  };
}

function input(endpoint = `https://push.example.com/${randomUUID()}`) {
  return {
    endpoint,
    expirationTime: null,
    keys: { auth: authKey, p256dh: subscriptionPublicKey },
  };
}

function activeDirectoryUser(userId: string): DirectoryUserDto {
  return {
    displayName: "Push Test",
    id: userId,
    locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
    roles: ["STAFF"],
  };
}

describe("PushService configuration and subscription ownership", () => {
  let repository: PushSubscriptionsRepository;
  let identity: IdentityService;
  let service: PushService;

  beforeEach(() => {
    repository = new PushSubscriptionsRepository();
    identity = {
      findDirectoryUser: vi.fn(async (userId: string) =>
        userId === inactiveUserId ? undefined : activeDirectoryUser(userId),
      ),
    } as unknown as IdentityService;
    service = new PushService(
      new ConfigService({ VAPID_PUBLIC_KEY: publicKey, WEB_PUSH_ENABLED: "true" }),
      identity,
      repository,
    );
  });

  it("keeps Web Push disabled by default and returns no public key", () => {
    const disabled = new PushService(new ConfigService({}), identity, repository);
    expect(disabled.configuration()).toEqual({ enabled: false, vapidPublicKey: null });
  });

  it("returns only the enabled flag and valid public VAPID key", () => {
    expect(service.configuration()).toEqual({ enabled: true, vapidPublicKey: publicKey });
    expect(service.configuration()).not.toHaveProperty("vapidPrivateKey");
    expect(service.configuration()).not.toHaveProperty("vapidSubject");
  });

  it("fails closed when the feature flag is true but the public key is invalid", () => {
    const invalid = new PushService(
      new ConfigService({ VAPID_PUBLIC_KEY: "invalid", WEB_PUSH_ENABLED: "true" }),
      identity,
      repository,
    );
    expect(invalid.configuration()).toEqual({ enabled: false, vapidPublicKey: null });
  });

  it("accepts a new subscription without userId and assigns the authenticated principal", async () => {
    const subscription = input();
    await expect(service.subscribe(subscription, principal())).resolves.toEqual({ active: true });
    await expect(repository.isActive(subscription.endpoint, firstUserId)).resolves.toBe(true);
  });

  it("rejects an attempted userId override in the strict request body", async () => {
    await expect(
      service.subscribe({ ...input(), userId: secondUserId }, principal()),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("syncs and reactivates the same endpoint for the same owner", async () => {
    const subscription = input();
    await service.subscribe(subscription, principal());
    await service.unsubscribe({ endpoint: subscription.endpoint }, principal());
    await expect(repository.isActive(subscription.endpoint, firstUserId)).resolves.toBe(false);
    await expect(
      service.subscribe(
        { ...subscription, expirationTime: Date.now() + 86_400_000 },
        principal(),
      ),
    ).resolves.toEqual({ active: true });
    await expect(repository.isActive(subscription.endpoint, firstUserId)).resolves.toBe(true);
  });

  it("returns conflict when the same endpoint belongs to another user", async () => {
    const subscription = input();
    await service.subscribe(subscription, principal());
    await expect(
      service.subscribe(subscription, principal(secondUserId)),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("never reassigns user_id after an endpoint ownership conflict", async () => {
    const subscription = input();
    await service.subscribe(subscription, principal());
    await expect(service.subscribe(subscription, principal(secondUserId))).rejects.toThrow();
    await expect(repository.isActive(subscription.endpoint, firstUserId)).resolves.toBe(true);
    await expect(repository.isActive(subscription.endpoint, secondUserId)).resolves.toBe(false);
  });

  it("rejects expired enrollment and never counts expired subscriptions as usable", async () => {
    const old = input();
    const clock = vi.spyOn(Date, "now");
    try {
      const now = Date.now();
      clock.mockReturnValue(now);
      await expect(service.subscribe({ ...old, expirationTime: now }, principal())).rejects.toThrow("nu mai este valabilă");
      await service.subscribe({ ...old, expirationTime: now + 1000 }, principal());
      for (let i = 1; i < limit; i++) await service.subscribe(input(), principal());
      clock.mockReturnValue(now + 1000);
      expect(await service.status({ endpoint: old.endpoint }, principal())).toEqual({ active: false });
      await expect(service.subscribe(input(), principal())).resolves.toEqual({ active: true });
      await expect(service.subscribe(old, principal())).rejects.toThrow("limita");
    } finally {
      clock.mockRestore();
    }
  });

  it("allows two devices for the same user", async () => {
    const first = input();
    const second = input();
    await service.subscribe(first, principal());
    await service.subscribe(second, principal());
    await expect(repository.isActive(first.endpoint, firstUserId)).resolves.toBe(true);
    await expect(repository.isActive(second.endpoint, firstUserId)).resolves.toBe(true);
  });

  it("enforces the approved maximum of twenty active subscriptions without deleting old rows", async () => {
    expect(limit).toBe(20);
    const subscriptions = Array.from({ length: limit }, () => input());
    for (const subscription of subscriptions) await service.subscribe(subscription, principal());
    await expect(service.subscribe(input(), principal())).rejects.toBeInstanceOf(ConflictException);
    for (const subscription of subscriptions) {
      await expect(repository.isActive(subscription.endpoint, firstUserId)).resolves.toBe(true);
    }
  });

  it.each([
    "http://push.example.com/device",
    "https://localhost/device",
    "https://127.0.0.1/device",
    "https://10.0.0.5/device",
    "https://192.168.1.10/device",
    "https://service.internal/device",
  ])("rejects unsafe push endpoint %s", async (endpoint) => {
    await expect(service.subscribe(input(endpoint), principal())).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("rejects invalid p256dh and auth key material", async () => {
    await expect(
      service.subscribe(
        { ...input(), keys: { auth: "short", p256dh: "not-a-public-key" } },
        principal(),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("deactivates an owned subscription without deleting it", async () => {
    const subscription = input();
    await service.subscribe(subscription, principal());
    await expect(
      service.unsubscribe({ endpoint: subscription.endpoint }, principal()),
    ).resolves.toEqual({ active: false });
    await expect(repository.isActive(subscription.endpoint, firstUserId)).resolves.toBe(false);
  });

  it("safely refuses unsubscribe for another user's endpoint", async () => {
    const subscription = input();
    await service.subscribe(subscription, principal());
    await expect(
      service.unsubscribe({ endpoint: subscription.endpoint }, principal(secondUserId)),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(repository.isActive(subscription.endpoint, firstUserId)).resolves.toBe(true);
  });

  it("treats repeated unsubscribe of an owned inactive subscription as idempotent", async () => {
    const subscription = input();
    await service.subscribe(subscription, principal());
    await service.unsubscribe({ endpoint: subscription.endpoint }, principal());
    await expect(
      service.unsubscribe({ endpoint: subscription.endpoint }, principal()),
    ).resolves.toEqual({ active: false });
  });

  it("reports status only for the principal's matching active endpoint", async () => {
    const subscription = input();
    await service.subscribe(subscription, principal());
    await expect(service.status({ endpoint: subscription.endpoint }, principal())).resolves.toEqual({
      active: true,
    });
    await expect(
      service.status({ endpoint: subscription.endpoint }, principal(secondUserId)),
    ).resolves.toEqual({ active: false });
  });

  it("rejects subscription enrollment for an inactive user", async () => {
    await expect(
      service.subscribe(input(), principal(inactiveUserId)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
