import { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "vitest";
import { PushDeliveryConfig } from "./push-delivery.config";

describe("PushDeliveryConfig", () => {
  it("keeps delivery disabled with safe defaults", () => {
    const config = new PushDeliveryConfig(new ConfigService({}));

    expect(config.enabled).toBe(false);
    expect(config.batchSize).toBe(50);
    expect(config.leaseSeconds).toBe(90);
    expect(config.maxAttempts).toBe(6);
    expect(config.retryBaseSeconds).toBe(30);
    expect(config.retryMaxSeconds).toBe(3_600);
    expect(config.scanIntervalSeconds).toBe(30);
    expect(config.ttlSeconds).toBe(300);
  });

  it("accepts explicit positive settings and rejects unsafe numeric values", () => {
    const config = new PushDeliveryConfig(
      new ConfigService({
        PUSH_DELIVERY_BATCH_SIZE: "12",
        PUSH_DELIVERY_LEASE_SECONDS: "45",
        PUSH_MAX_ATTEMPTS: "4",
        PUSH_RETRY_BASE_SECONDS: "5",
        PUSH_RETRY_MAX_SECONDS: "120",
        PUSH_SCAN_INTERVAL_SECONDS: "10",
        PUSH_TTL_SECONDS: "60",
        WEB_PUSH_DELIVERY_ENABLED: " TRUE ",
      }),
    );

    expect(config.enabled).toBe(true);
    expect(config.batchSize).toBe(12);
    expect(config.leaseSeconds).toBe(45);
    expect(config.maxAttempts).toBe(4);
    expect(config.retryBaseSeconds).toBe(5);
    expect(config.retryMaxSeconds).toBe(120);
    expect(config.scanIntervalSeconds).toBe(10);
    expect(config.ttlSeconds).toBe(60);
  });
});
