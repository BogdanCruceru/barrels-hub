import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

function positiveInteger(value: string | undefined, fallback: number): number {
  if (!value?.trim()) return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function webPushDeliveryEnabled(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === "true";
}

export function webPushTtlSeconds(value: string | undefined): number {
  return positiveInteger(value, 300);
}

@Injectable()
export class PushDeliveryConfig {
  constructor(private readonly config: ConfigService) {}

  get enabled(): boolean {
    return webPushDeliveryEnabled(this.config.get<string>("WEB_PUSH_DELIVERY_ENABLED"));
  }

  get conversationEnabled(): boolean {
    return this.config.get<string>("TASK_CONVERSATION_ENABLED") === "true";
  }

  get deferInitialScan(): boolean {
    return this.config.get<string>("COMMERCIAL_STARTUP_MODE") === "verify-legacy-v23";
  }

  get assignmentNotificationsEnabled(): boolean {
    return process.env.TASK_ASSIGNMENT_NOTIFICATIONS_ENABLED === "true";
  }

  get batchSize(): number {
    return positiveInteger(this.config.get<string>("PUSH_DELIVERY_BATCH_SIZE"), 50);
  }

  get leaseSeconds(): number {
    return positiveInteger(this.config.get<string>("PUSH_DELIVERY_LEASE_SECONDS"), 90);
  }

  get maxAttempts(): number {
    return positiveInteger(this.config.get<string>("PUSH_MAX_ATTEMPTS"), 6);
  }

  get retryBaseSeconds(): number {
    return positiveInteger(this.config.get<string>("PUSH_RETRY_BASE_SECONDS"), 30);
  }

  get retryMaxSeconds(): number {
    return positiveInteger(this.config.get<string>("PUSH_RETRY_MAX_SECONDS"), 3_600);
  }

  get scanIntervalSeconds(): number {
    return positiveInteger(this.config.get<string>("PUSH_SCAN_INTERVAL_SECONDS"), 30);
  }

  get ttlSeconds(): number {
    return webPushTtlSeconds(this.config.get<string>("PUSH_TTL_SECONDS"));
  }
}
