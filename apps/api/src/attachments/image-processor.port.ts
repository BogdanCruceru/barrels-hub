export const imageProcessingErrorCodes = [
  "FILE_TOO_LARGE",
  "UNSUPPORTED_IMAGE_TYPE",
  "INVALID_IMAGE",
  "IMAGE_TOO_MANY_PIXELS",
  "IMAGE_PROCESSING_FAILED",
] as const;

export type ImageProcessingErrorCode = (typeof imageProcessingErrorCodes)[number];

const safeErrorMessages: Record<ImageProcessingErrorCode, string> = {
  FILE_TOO_LARGE: "Fișierul depășește limita permisă.",
  IMAGE_PROCESSING_FAILED: "Imaginea nu a putut fi procesată.",
  IMAGE_TOO_MANY_PIXELS: "Imaginea depășește limita de pixeli permisă.",
  INVALID_IMAGE: "Fișierul nu conține o imagine validă.",
  UNSUPPORTED_IMAGE_TYPE: "Tipul imaginii nu este acceptat.",
};

export class ImageProcessingError extends Error {
  constructor(readonly code: ImageProcessingErrorCode) {
    super(safeErrorMessages[code]);
    this.name = "ImageProcessingError";
  }
}

export interface ProcessImageInput {
  bytes: Uint8Array;
  declaredMediaType?: string;
  thumbnail?: boolean;
}

export type DetectedImageMediaType = "image/heic" | "image/jpeg" | "image/png" | "image/webp";

export type CanonicalImageMediaType = "image/jpeg" | "image/png";

export interface ProcessedImage {
  canonicalMediaType: CanonicalImageMediaType;
  detectedMediaType: DetectedImageMediaType;
  height: number;
  normalizedBytes: Uint8Array;
  thumbnail?: Uint8Array;
  sizeBytes: number;
  width: number;
}

export abstract class ImageProcessorPort {
  abstract process(input: ProcessImageInput): Promise<ProcessedImage>;
}
