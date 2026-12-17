import { ECDH } from "node:crypto";
import { isIP } from "node:net";
import {
  pushSubscriptionEndpointSchema,
  pushSubscriptionSchema,
  type AuthPrincipal,
  type PushConfigurationDto,
  type PushSubscriptionResultDto,
  type PushSubscriptionStatusDto,
} from "@barrels/contracts";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { IdentityService } from "../auth/identity.service";
import { PushSubscriptionsRepository } from "./push-subscriptions.repository";

const privateIpv4Ranges = [
  ([a]: number[]) => a === 0,
  ([a]: number[]) => a === 10,
  ([a]: number[]) => a === 100,
  ([a]: number[]) => a === 127,
  ([a, b]: number[]) => a === 169 && b === 254,
  ([a, b]: number[]) => a === 172 && b !== undefined && b >= 16 && b <= 31,
  ([a, b]: number[]) => a === 192 && b === 168,
  ([a]: number[]) => a !== undefined && a >= 224,
];

function decodeBase64Url(value: string): Buffer | undefined {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return undefined;
  try {
    const decoded = Buffer.from(value, "base64url");
    return decoded.length ? decoded : undefined;
  } catch {
    return undefined;
  }
}

export function isValidVapidPublicKey(value: string | undefined): value is string {
  if (!value) return false;
  const decoded = decodeBase64Url(value);
  if (!decoded || decoded.length !== 65 || decoded[0] !== 4) return false;
  try {
    ECDH.convertKey(decoded, "prime256v1", undefined, undefined, "uncompressed");
    return true;
  } catch {
    return false;
  }
}

function isPrivateIpv4(hostname: string): boolean {
  const octets = hostname.split(".").map(Number);
  return octets.length === 4 && privateIpv4Ranges.some((matches) => matches(octets));
}

function isPrivateIpv6(hostname: string): boolean {
  const normalized = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (normalized === "::" || normalized === "::1") return true;
  if (normalized.startsWith("fc") || normalized.startsWith("fd") || normalized.startsWith("fe8")) {
    return true;
  }
  const mappedIpv4 = normalized.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1];
  return Boolean(mappedIpv4 && isPrivateIpv4(mappedIpv4));
}

export function isAllowedPushEndpoint(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;

  const hostname = url.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".lan")
  ) {
    return false;
  }

  const ipVersion = isIP(hostname.replace(/^\[|\]$/g, ""));
  if (ipVersion === 4) return !isPrivateIpv4(hostname);
  if (ipVersion === 6) return !isPrivateIpv6(hostname);
  return hostname.includes(".");
}

function validSubscriptionKeys(keys: { auth: string; p256dh: string }): boolean {
  const auth = decodeBase64Url(keys.auth);
  const p256dh = decodeBase64Url(keys.p256dh);
  if (!auth || auth.length !== 16 || !p256dh || p256dh.length !== 65 || p256dh[0] !== 4) {
    return false;
  }
  try {
    ECDH.convertKey(p256dh, "prime256v1", undefined, undefined, "uncompressed");
    return true;
  } catch {
    return false;
  }
}

@Injectable()
export class PushService {
  constructor(
    private readonly config: ConfigService,
    private readonly identity: IdentityService,
    private readonly subscriptions: PushSubscriptionsRepository,
  ) {}

  configuration(): PushConfigurationDto {
    if (this.config.get<string>("WEB_PUSH_ENABLED", "false").trim().toLowerCase() !== "true") {
      return { enabled: false, vapidPublicKey: null };
    }
    const vapidPublicKey = this.config.get<string>("VAPID_PUBLIC_KEY");
    return isValidVapidPublicKey(vapidPublicKey)
      ? { enabled: true, vapidPublicKey }
      : { enabled: false, vapidPublicKey: null };
  }

  async subscribe(rawInput: unknown, principal: AuthPrincipal): Promise<PushSubscriptionResultDto> {
    this.assertEnabled();
    await this.assertActiveUser(principal.userId);
    const input = this.parseSubscription(rawInput);
    const outcome = await this.subscriptions.save({
      endpoint: input.endpoint,
      expirationTime:
        input.expirationTime === null || input.expirationTime === undefined
          ? null
          : new Date(input.expirationTime).toISOString(),
      keys: input.keys,
      userId: principal.userId,
    });
    if (outcome === "conflict") {
      throw new ConflictException("Subscripția este deja asociată altui cont.");
    }
    if (outcome === "gone" || outcome === "expired") {
      throw new ConflictException("Subscripția Web Push nu mai este valabilă.");
    }
    if (outcome === "limit") {
      throw new ConflictException("Ai atins limita de dispozitive cu notificări active.");
    }
    return { active: true };
  }

  async unsubscribe(rawInput: unknown, principal: AuthPrincipal): Promise<PushSubscriptionResultDto> {
    this.assertEnabled();
    const endpoint = this.parseEndpoint(rawInput);
    const outcome = await this.subscriptions.disable(endpoint, principal.userId);
    if (outcome === "foreign") {
      throw new ForbiddenException("Subscripția nu poate fi modificată.");
    }
    return { active: false };
  }

  async status(rawInput: unknown, principal: AuthPrincipal): Promise<PushSubscriptionStatusDto> {
    this.assertEnabled();
    const endpoint = this.parseEndpoint(rawInput);
    return { active: await this.subscriptions.isActive(endpoint, principal.userId) };
  }

  private assertEnabled(): void {
    if (!this.configuration().enabled) {
      throw new ServiceUnavailableException("Notificările push nu sunt disponibile.");
    }
  }

  private async assertActiveUser(userId: string): Promise<void> {
    if (!(await this.identity.findDirectoryUser(userId))) {
      throw new ForbiddenException("Contul nu este activ.");
    }
  }

  private parseSubscription(rawInput: unknown) {
    const parsed = pushSubscriptionSchema.safeParse(rawInput);
    if (
      !parsed.success ||
      !isAllowedPushEndpoint(parsed.data.endpoint) ||
      !validSubscriptionKeys(parsed.data.keys)
    ) {
      throw new BadRequestException("Subscripția Web Push nu este validă.");
    }
    return parsed.data;
  }

  private parseEndpoint(rawInput: unknown): string {
    const parsed = pushSubscriptionEndpointSchema.safeParse(rawInput);
    if (!parsed.success || !isAllowedPushEndpoint(parsed.data.endpoint)) {
      throw new BadRequestException("Endpointul Web Push nu este valid.");
    }
    return parsed.data.endpoint;
  }
}
