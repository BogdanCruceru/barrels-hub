import {
  type AuthPrincipal,
  type PushConfigurationDto,
  type PushSubscriptionInput,
  pushSubscriptionSchema,
} from "@barrels/contracts";
import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import webpush from "web-push";
import { IdentityService } from "../auth/identity.service";
import { PushNotificationsRepository } from "./push-notifications.repository";

const notificationRoles = new Set([
  "EXECUTIVE_MANAGER",
  "DIVISION_MANAGER",
  "LOCATION_MANAGER",
  "DEPARTMENT_MANAGER",
]);

interface PushPayload {
  body: string;
  tag: string;
  title: string;
  url: string;
}

@Injectable()
export class PushNotificationsService {
  private readonly logger = new Logger(PushNotificationsService.name);
  private readonly publicKey?: string;
  private readonly privateKey?: string;

  constructor(
    config: ConfigService,
    private readonly identity: IdentityService,
    private readonly repository: PushNotificationsRepository,
  ) {
    this.publicKey = config.get<string>("VAPID_PUBLIC_KEY")?.trim() || undefined;
    this.privateKey = config.get<string>("VAPID_PRIVATE_KEY")?.trim() || undefined;
    const subject = config.get<string>("VAPID_SUBJECT", "mailto:it@barrels.pub");
    if (this.publicKey && this.privateKey) {
      webpush.setVapidDetails(subject, this.publicKey, this.privateKey);
    } else {
      this.logger.warn("Notificarile push sunt inactive: cheile VAPID lipsesc.");
    }
  }

  getConfiguration(): PushConfigurationDto {
    return this.configured ? { enabled: true, publicKey: this.publicKey } : { enabled: false };
  }

  async subscribe(rawInput: unknown, principal: AuthPrincipal): Promise<void> {
    this.assertConfigured();
    const parsed = pushSubscriptionSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException("Abonamentul pentru notificari nu este valid.");
    }
    await this.repository.save(principal.userId, parsed.data);
  }

  async unsubscribe(endpoint: string, principal: AuthPrincipal): Promise<void> {
    if (!endpoint.trim()) throw new BadRequestException("Endpointul abonamentului este obligatoriu.");
    await this.repository.deleteForUser(principal.userId, endpoint);
  }

  async notifyLocationManagers(locationId: string, payload: PushPayload): Promise<void> {
    if (!this.configured) return;
    const recipients = (await this.identity.listAdminUsers())
      .filter(
        (user) =>
          user.active &&
          user.locationIds.includes(locationId) &&
          user.roles.some((role) => notificationRoles.has(role)),
      )
      .map((user) => user.id);
    const subscriptions = await this.repository.listForUsers(recipients);
    await Promise.all(subscriptions.map((subscription) => this.send(subscription, payload)));
  }

  async notifyUser(userId: string, payload: PushPayload): Promise<void> {
    if (!this.configured) return;
    const subscriptions = await this.repository.listForUsers([userId]);
    await Promise.all(subscriptions.map((subscription) => this.send(subscription, payload)));
  }

  private get configured(): boolean {
    return Boolean(this.publicKey && this.privateKey);
  }

  private assertConfigured(): void {
    if (!this.configured) {
      throw new ServiceUnavailableException("Notificarile push nu sunt inca configurate.");
    }
  }

  private async send(subscription: PushSubscriptionInput, payload: PushPayload): Promise<void> {
    try {
      await webpush.sendNotification(subscription, JSON.stringify(payload), {
        TTL: 60 * 60,
        urgency: "high",
      });
    } catch (error) {
      const statusCode =
        error && typeof error === "object" && "statusCode" in error
          ? Number(error.statusCode)
          : undefined;
      if (statusCode === 404 || statusCode === 410) {
        await this.repository.deleteEndpoint(subscription.endpoint);
        return;
      }
      this.logger.warn(`Transmiterea unei notificari push a esuat${statusCode ? ` (${statusCode})` : ""}.`);
    }
  }
}
