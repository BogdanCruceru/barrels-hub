import { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "vitest";
import { BlockageReviewConfig, DEFAULT_INITIAL_REVIEW_HOURS } from "./blockage-review.config";

describe("BlockageReviewConfig", () => {
  it("uses the documented two-hour default only when the setting is absent", () => {
    const config = new BlockageReviewConfig(new ConfigService({}));
    expect(config.initialReviewHours).toBe(DEFAULT_INITIAL_REVIEW_HOURS);
    expect(config.initialReviewHours).toBe(2);
  });

  it.each(["", "0", "-1", "NaN", "Infinity"])(
    "fails startup for the explicit invalid value %j",
    (value) => {
      const config = new BlockageReviewConfig(
        new ConfigService({ BLOCKAGE_INITIAL_REVIEW_HOURS: value }),
      );
      expect(() => config.onModuleInit()).toThrow("BLOCKAGE_INITIAL_REVIEW_HOURS");
    },
  );

  it("accepts a positive fractional number of elapsed hours", () => {
    const config = new BlockageReviewConfig(
      new ConfigService({ BLOCKAGE_INITIAL_REVIEW_HOURS: "1.5" }),
    );
    expect(config.initialReviewHours).toBe(1.5);
  });
});
