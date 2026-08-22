import { existsSync, readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { MAX_RAW_BYTES } from "./attachment-processing.policy";
import { ImageProcessingError } from "./image-processor.port";
import {
  MAX_EDGE,
  SharpImageProcessorAdapter,
  validateChannelCount,
} from "./sharp-image-processor.adapter";

const processor = new SharpImageProcessorAdapter();

async function solidImage(
  format: "jpeg" | "png" | "webp",
  width: number,
  height: number,
  alpha = 1,
): Promise<Uint8Array> {
  const pipeline = sharp({
    create: {
      background: { alpha, b: 40, g: 120, r: 200 },
      channels: alpha < 1 ? 4 : 3,
      height,
      width,
    },
  });
  if (format === "jpeg") return pipeline.jpeg().toBuffer();
  if (format === "webp") return pipeline.webp().toBuffer();
  return pipeline.png().toBuffer();
}

async function expectProcessingError(
  promise: Promise<unknown>,
  code: ImageProcessingError["code"],
): Promise<void> {
  await expect(promise).rejects.toMatchObject({ code, name: "ImageProcessingError" });
}

describe("SharpImageProcessorAdapter", () => {
  it("normalizes a valid JPEG and reports the actual output", async () => {
    const result = await processor.process({ bytes: await solidImage("jpeg", 320, 180) });
    const metadata = await sharp(result.normalizedBytes).metadata();

    expect(result).toMatchObject({
      canonicalMediaType: "image/jpeg",
      detectedMediaType: "image/jpeg",
      height: 180,
      width: 320,
    });
    expect(result.sizeBytes).toBe(result.normalizedBytes.byteLength);
    expect(metadata).toMatchObject({ format: "jpeg", height: 180, width: 320 });
  });

  it("rejects empty, truncated, and oversized JPEG input", async () => {
    await expectProcessingError(processor.process({ bytes: new Uint8Array() }), "INVALID_IMAGE");
    await expectProcessingError(
      processor.process({ bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00]) }),
      "INVALID_IMAGE",
    );
    await expectProcessingError(
      processor.process({ bytes: new Uint8Array(MAX_RAW_BYTES + 1) }),
      "FILE_TOO_LARGE",
    );
  });

  it("applies EXIF orientation and strips metadata", async () => {
    const input = await sharp({
      create: {
        background: { b: 10, g: 20, r: 30 },
        channels: 3,
        height: 20,
        width: 40,
      },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const inputMetadata = await sharp(input).metadata();
    expect(inputMetadata.orientation).toBe(6);
    expect(inputMetadata.exif).toBeDefined();

    const result = await processor.process({ bytes: input });
    const outputMetadata = await sharp(result.normalizedBytes).metadata();
    expect(result).toMatchObject({ height: 40, width: 20 });
    expect(outputMetadata.orientation).toBeUndefined();
    expect(outputMetadata.exif).toBeUndefined();
    expect(outputMetadata.iptc).toBeUndefined();
    expect(outputMetadata.xmp).toBeUndefined();
  });

  it("converts opaque PNG to JPEG", async () => {
    const result = await processor.process({ bytes: await solidImage("png", 120, 80) });
    expect(result).toMatchObject({
      canonicalMediaType: "image/jpeg",
      detectedMediaType: "image/png",
    });
    await expect(sharp(result.normalizedBytes).metadata()).resolves.toMatchObject({
      format: "jpeg",
    });
  });

  it("preserves PNG alpha in canonical PNG output", async () => {
    const result = await processor.process({ bytes: await solidImage("png", 120, 80, 0.4) });
    const metadata = await sharp(result.normalizedBytes).metadata();
    expect(result).toMatchObject({
      canonicalMediaType: "image/png",
      detectedMediaType: "image/png",
    });
    expect(metadata).toMatchObject({ format: "png", hasAlpha: true });
  });

  it("normalizes opaque and transparent WebP", async () => {
    const opaque = await processor.process({ bytes: await solidImage("webp", 100, 60) });
    const transparent = await processor.process({
      bytes: await solidImage("webp", 100, 60, 0.25),
    });

    expect(opaque).toMatchObject({
      canonicalMediaType: "image/jpeg",
      detectedMediaType: "image/webp",
    });
    expect(transparent).toMatchObject({
      canonicalMediaType: "image/png",
      detectedMediaType: "image/webp",
    });
    await expect(sharp(transparent.normalizedBytes).metadata()).resolves.toMatchObject({
      format: "png",
      hasAlpha: true,
    });
  });

  it("uses real bytes instead of the declared media type", async () => {
    const png = await solidImage("png", 64, 64);
    const result = await processor.process({ bytes: png, declaredMediaType: "image/jpeg" });
    expect(result.detectedMediaType).toBe("image/png");

    await expectProcessingError(
      processor.process({
        bytes: new TextEncoder().encode("not an image"),
        declaredMediaType: "image/jpeg",
      }),
      "UNSUPPORTED_IMAGE_TYPE",
    );
  });

  it("validates metadata channel count before full decode", () => {
    expect(() => validateChannelCount({ channels: 1 })).not.toThrow();
    expect(() => validateChannelCount({ channels: 4 })).not.toThrow();
    expect(() => validateChannelCount({})).toThrowError(
      expect.objectContaining({ code: "INVALID_IMAGE" }),
    );
    expect(() => validateChannelCount({ channels: 0 })).toThrowError(
      expect.objectContaining({ code: "INVALID_IMAGE" }),
    );
    expect(() => validateChannelCount({ channels: 1.5 })).toThrowError(
      expect.objectContaining({ code: "INVALID_IMAGE" }),
    );
    expect(() => validateChannelCount({ channels: 5 })).toThrowError(
      expect.objectContaining({ code: "UNSUPPORTED_IMAGE_TYPE" }),
    );
  });

  it("rejects an image over 20 MP before normalization", async () => {
    const oversized = await solidImage("png", 5000, 4001);
    await expectProcessingError(processor.process({ bytes: oversized }), "IMAGE_TOO_MANY_PIXELS");
  });

  it("resizes inside 2560 without enlarging smaller images", async () => {
    const large = await processor.process({ bytes: await solidImage("jpeg", 3000, 1000) });
    const small = await processor.process({ bytes: await solidImage("jpeg", 640, 480) });

    expect(large).toMatchObject({ height: 853, width: MAX_EDGE });
    expect(small).toMatchObject({ height: 480, width: 640 });
  });
});

interface Measurement<T> {
  elapsedMs: number;
  peakRssBytes: number;
  value: T;
}

async function measure<T>(operation: () => Promise<T>): Promise<Measurement<T>> {
  const startedAt = performance.now();
  let peakRssBytes = process.memoryUsage().rss;
  const sampler = setInterval(() => {
    peakRssBytes = Math.max(peakRssBytes, process.memoryUsage().rss);
  }, 10);
  try {
    const value = await operation();
    peakRssBytes = Math.max(peakRssBytes, process.memoryUsage().rss);
    return { elapsedMs: performance.now() - startedAt, peakRssBytes, value };
  } finally {
    clearInterval(sampler);
  }
}

const samplePath = process.env.BH103_HEIC_SAMPLE_PATH;
const iphonePath = process.env.BH103_IPHONE_HEIC_PATH;
const externalFixturesAvailable =
  samplePath !== undefined &&
  iphonePath !== undefined &&
  existsSync(samplePath) &&
  existsSync(iphonePath);
const externalSamplePath = samplePath ?? "";
const externalIphonePath = iphonePath ?? "";

describe.skipIf(!externalFixturesAvailable)(
  "SharpImageProcessorAdapter external HEIC fixtures",
  () => {
    it("fully decodes and normalizes sample1 HEIC", async () => {
      const measurement = await measure(() =>
        processor.process({
          bytes: readFileSync(externalSamplePath),
          declaredMediaType: "image/heic",
        }),
      );
      expect(measurement.value).toMatchObject({
        canonicalMediaType: "image/jpeg",
        detectedMediaType: "image/heic",
        height: 960,
        width: 1440,
      });
      await expect(sharp(measurement.value.normalizedBytes).metadata()).resolves.toMatchObject({
        format: "jpeg",
        height: 960,
        width: 1440,
      });
      console.info(
        `BH103_HEIC_SAMPLE elapsed_ms=${measurement.elapsedMs.toFixed(1)} peak_rss_bytes=${measurement.peakRssBytes} output_bytes=${measurement.value.sizeBytes}`,
      );
    });

    it("reads iPhone HEIC dimensions and rejects it above 20 MP", async () => {
      const bytes = readFileSync(externalIphonePath);
      const metadata = await sharp(bytes, {
        failOn: "warning",
        limitInputPixels: 25_000_000,
        unlimited: false,
      }).metadata();
      expect(metadata).toMatchObject({
        compression: "hevc",
        format: "heif",
        height: 4284,
        width: 5712,
      });

      const measurement = await measure(async () => {
        try {
          await processor.process({ bytes, declaredMediaType: "image/heif" });
          return undefined;
        } catch (error) {
          return error;
        }
      });
      expect(measurement.value).toMatchObject({
        code: "IMAGE_TOO_MANY_PIXELS",
        name: "ImageProcessingError",
      });
      console.info(
        `BH103_HEIC_IPHONE elapsed_ms=${measurement.elapsedMs.toFixed(1)} peak_rss_bytes=${measurement.peakRssBytes}`,
      );
    });
  },
);
