import { Injectable } from "@nestjs/common";
import sharp, { type Metadata, type Sharp } from "sharp";
import { MAX_RAW_BYTES } from "./attachment-processing.policy";
import {
  type CanonicalImageMediaType,
  type DetectedImageMediaType,
  ImageProcessingError,
  ImageProcessorPort,
  type ProcessedImage,
  type ProcessImageInput,
} from "./image-processor.port";

export const MAX_PIXELS = 20_000_000;
export const METADATA_PROBE_MAX_PIXELS = 25_000_000;
export const MAX_EDGE = 2560;
export const JPEG_QUALITY = 80;
export const PROCESSING_TIMEOUT_SECONDS = 15;

sharp.concurrency(1);
sharp.cache(false);

type SupportedInputKind = "heic" | "jpeg" | "png" | "webp";

interface DetectedInput {
  kind: SupportedInputKind;
  mediaType: DetectedImageMediaType;
}

const hevcBrands = new Set(["heic", "heis", "heix", "heim", "hevc", "hevs", "hevx", "hevm"]);

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

function readUint32BigEndian(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, false);
}

function hasHevcFtypBrand(bytes: Uint8Array): boolean {
  const scanLimit = Math.min(bytes.byteLength, 4096);
  let offset = 0;

  while (offset + 8 <= scanLimit) {
    const boxSize = readUint32BigEndian(bytes, offset);
    const boxType = ascii(bytes, offset + 4, 4);
    if (boxSize < 8 || offset + boxSize > bytes.byteLength) return false;

    if (boxType === "ftyp") {
      if (boxSize < 16) return false;
      const brands = [ascii(bytes, offset + 8, 4)];
      for (let brandOffset = offset + 16; brandOffset + 4 <= offset + boxSize; brandOffset += 4) {
        brands.push(ascii(bytes, brandOffset, 4));
      }
      return brands.some((brand) => hevcBrands.has(brand));
    }

    offset += boxSize;
  }

  return false;
}

function detectInput(bytes: Uint8Array): DetectedInput {
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { kind: "jpeg", mediaType: "image/jpeg" };
  }

  const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (
    bytes.byteLength >= pngSignature.length &&
    pngSignature.every((value, index) => bytes[index] === value)
  ) {
    return { kind: "png", mediaType: "image/png" };
  }

  if (bytes.byteLength >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    return { kind: "webp", mediaType: "image/webp" };
  }

  if (hasHevcFtypBrand(bytes)) {
    return { kind: "heic", mediaType: "image/heic" };
  }

  throw new ImageProcessingError("UNSUPPORTED_IMAGE_TYPE");
}

function isPixelLimitError(error: unknown): boolean {
  return error instanceof Error && /pixel limit/i.test(error.message);
}

function isTimeoutError(error: unknown): boolean {
  return error instanceof Error && /timeout/i.test(error.message);
}

function isInvalidDecodeError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /(corrupt|decode|end of input|heifload|invalid|jpegload|pngload|premature|truncated|unsupported image|webpload)/i.test(
      error.message,
    )
  );
}

export function validateChannelCount(metadata: { channels?: unknown }): void {
  const channels = metadata.channels;
  if (typeof channels !== "number" || !Number.isInteger(channels) || channels < 1) {
    throw new ImageProcessingError("INVALID_IMAGE");
  }
  if (channels > 4) {
    throw new ImageProcessingError("UNSUPPORTED_IMAGE_TYPE");
  }
}

function validateMetadata(metadata: Metadata, detected: DetectedInput): void {
  validateChannelCount(metadata);

  const { height, width } = metadata;
  if (!Number.isInteger(width) || !Number.isInteger(height) || !width || !height) {
    throw new ImageProcessingError("INVALID_IMAGE");
  }

  if (metadata.pages !== undefined && metadata.pages > 1) {
    throw new ImageProcessingError("UNSUPPORTED_IMAGE_TYPE");
  }

  const expectedFormat: Record<Exclude<SupportedInputKind, "heic">, string> = {
    jpeg: "jpeg",
    png: "png",
    webp: "webp",
  };
  if (detected.kind === "heic") {
    if (metadata.format !== "heif" || metadata.compression !== "hevc") {
      throw new ImageProcessingError("INVALID_IMAGE");
    }
  } else if (metadata.format !== expectedFormat[detected.kind]) {
    throw new ImageProcessingError("INVALID_IMAGE");
  }

  if (BigInt(width) * BigInt(height) > BigInt(MAX_PIXELS)) {
    throw new ImageProcessingError("IMAGE_TOO_MANY_PIXELS");
  }
}

function outputPipeline(
  pipeline: Sharp,
  hasAlpha: boolean,
): {
  canonicalMediaType: CanonicalImageMediaType;
  pipeline: Sharp;
} {
  if (hasAlpha) {
    return {
      canonicalMediaType: "image/png",
      pipeline: pipeline.png({ adaptiveFiltering: true, compressionLevel: 9 }),
    };
  }
  return {
    canonicalMediaType: "image/jpeg",
    pipeline: pipeline.jpeg({ quality: JPEG_QUALITY }),
  };
}

@Injectable()
export class SharpImageProcessorAdapter extends ImageProcessorPort {
  async process(input: ProcessImageInput): Promise<ProcessedImage> {
    if (input.bytes.byteLength === 0) throw new ImageProcessingError("INVALID_IMAGE");
    if (input.bytes.byteLength > MAX_RAW_BYTES) {
      throw new ImageProcessingError("FILE_TOO_LARGE");
    }

    const detected = detectInput(input.bytes);
    const buffer = Buffer.from(input.bytes.buffer, input.bytes.byteOffset, input.bytes.byteLength);

    let metadata: Metadata;
    try {
      metadata = await sharp(buffer, {
        animated: false,
        failOn: "warning",
        limitInputPixels: METADATA_PROBE_MAX_PIXELS,
        pages: 1,
        unlimited: false,
      }).metadata();
    } catch (error) {
      if (isPixelLimitError(error)) throw new ImageProcessingError("IMAGE_TOO_MANY_PIXELS");
      throw new ImageProcessingError("INVALID_IMAGE");
    }

    validateMetadata(metadata, detected);

    try {
      const basePipeline = sharp(buffer, {
        animated: false,
        failOn: "warning",
        limitInputPixels: MAX_PIXELS,
        pages: 1,
        unlimited: false,
      })
        .autoOrient()
        .resize({
          fit: "inside",
          height: MAX_EDGE,
          width: MAX_EDGE,
          withoutEnlargement: true,
        })
        .timeout({ seconds: PROCESSING_TIMEOUT_SECONDS });
      const output = outputPipeline(basePipeline, metadata.hasAlpha === true);
      const { data, info } = await output.pipeline.toBuffer({ resolveWithObject: true });

      const actualMediaType = info.format === "png" ? "image/png" : "image/jpeg";
      if (actualMediaType !== output.canonicalMediaType || data.byteLength !== info.size) {
        throw new ImageProcessingError("IMAGE_PROCESSING_FAILED");
      }

      let thumbnail: Uint8Array | undefined;
      if (input.thumbnail) {
        // Start with enough detail for receipts and labels. Only reduce the edge when necessary.
        for (const edge of [320, 256, 192, 144, 96]) {
          const candidate = await sharp(data).resize({width:edge,height:edge,fit:"inside",withoutEnlargement:true})
            .flatten({background:"white"}).jpeg({quality:70,mozjpeg:true}).toBuffer();
          if (candidate.byteLength <= 12 * 1024) { thumbnail = candidate; break; }
        }
        if (!thumbnail) throw new ImageProcessingError("IMAGE_PROCESSING_FAILED");
      }
      return {
        ...(thumbnail ? {thumbnail} : {}),
        canonicalMediaType: output.canonicalMediaType,
        detectedMediaType: detected.mediaType,
        height: info.height,
        normalizedBytes: new Uint8Array(data),
        sizeBytes: data.byteLength,
        width: info.width,
      };
    } catch (error) {
      if (error instanceof ImageProcessingError) throw error;
      if (isPixelLimitError(error)) throw new ImageProcessingError("IMAGE_TOO_MANY_PIXELS");
      if (isTimeoutError(error)) throw new ImageProcessingError("IMAGE_PROCESSING_FAILED");
      if (isInvalidDecodeError(error)) throw new ImageProcessingError("INVALID_IMAGE");
      throw new ImageProcessingError("IMAGE_PROCESSING_FAILED");
    }
  }
}
