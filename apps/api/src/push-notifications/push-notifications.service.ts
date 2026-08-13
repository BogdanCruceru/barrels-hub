import {
  type AuthPrincipal,
  type PushConfigurationDto,
  type PushDeliverySummaryDto,
  type PushSubscriptionInput,
  pushSubscriptionSchema,
  pushTestSchema,
} from "@barrels/contracts";
import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import webpush from "web-push";
import { IdentityService } from "../auth/identity.service";
import { PushNotificationsRepository } from "./push-notifications.repository";

const notificationRoles = new Set(["EXECUTIVE_MANAGER", "DIVISION_MANAGER"]);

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
    if (!endpoint.trim())
      throw new BadRequestException("Endpointul abonamentului este obligatoriu.");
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
    await this.deliverToUser(userId, payload);
  }

  async sendTest(rawInput: unknown, userId: string): Promise<PushDeliverySummaryDto> {
    this.assertConfigured();
    const parsed = pushTestSchema.safeParse(rawInput);
    if (!parsed.success) throw new BadRequestException("Abonamentul testat nu este valid.");
    const subscriptions = (await this.repository.listForUsers([userId])).filter(
      (subscription) => subscription.endpoint === parsed.data.endpoint,
    );
    return this.deliverSubscriptions(subscriptions, {
      body: "Dacă vezi acest mesaj, alertele Barrels Hub funcționează în fundal.",
      tag: `push-test-${Date.now()}`,
      title: "Test alerte Barrels Hub",
      url: "/tasks",
    });
  }

  private async deliverToUser(
    userId: string,
    payload: PushPayload,
  ): Promise<PushDeliverySummaryDto> {
    if (!this.configured) return { failed: 0, sent: 0, subscriptions: 0 };
    const subscriptions = await this.repository.listForUsers([userId]);
    return this.deliverSubscriptions(subscriptions, payload);
  }

  private async deliverSubscriptions(
    subscriptions: PushSubscriptionInput[],
    payload: PushPayload,
  ): Promise<PushDeliverySummaryDto> {
    const results = await Promise.all(
      subscriptions.map((subscription) => this.send(subscription, payload)),
    );
    return {
      failed: results.filter((result) => result === "FAILED").length,
      sent: results.filter((result) => result === "SENT").length,
      subscriptions: subscriptions.length,
    };
  }

  private get configured(): boolean {
    return Boolean(this.publicKey && this.privateKey);
  }

  private assertConfigured(): void {
    if (!this.configured) {
      throw new ServiceUnavailableException("Notificarile push nu sunt inca configurate.");
    }
  }

  private async send(
    subscription: PushSubscriptionInput,
    payload: PushPayload,
  ): Promise<"FAILED" | "REMOVED" | "SENT"> {
    try {
      await webpush.sendNotification(subscription, JSON.stringify(payload), {
        TTL: 60 * 60,
        urgency: "high",
      });
      return "SENT";
    } catch (error) {
      const statusCode =
        error && typeof error === "object" && "statusCode" in error
          ? Number(error.statusCode)
          : undefined;
      if (statusCode === 404 || statusCode === 410) {
        await this.repository.deleteEndpoint(subscription.endpoint);
        return "REMOVED";
      }
      this.logger.warn(
        `Transmiterea unei notificari push a esuat${statusCode ? ` (${statusCode})` : ""}.`,
      );
      return "FAILED";
    }
  }
}
