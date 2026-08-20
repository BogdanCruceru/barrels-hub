export interface ObjectHead {
  contentType?: string;
  sizeBytes: number;
}

export interface SignedStorageUrl {
  url: string;
}

export interface ObjectReadOptions {
  maxBytes: number;
}

export class ObjectReadLimitExceededError extends Error {
  constructor() {
    super("Obiectul depășește limita permisă pentru citire.");
    this.name = "ObjectReadLimitExceededError";
  }
}

export abstract class ObjectStoragePort {
  abstract createSignedUpload(objectKey: string): Promise<SignedStorageUrl>;
  abstract head(objectKey: string): Promise<ObjectHead | null>;
  abstract read(objectKey: string, options: ObjectReadOptions): Promise<Uint8Array>;
  abstract writeNormalized(
    objectKey: string,
    content: Uint8Array,
    contentType: string,
  ): Promise<void>;
  abstract createSignedDownload(
    objectKey: string,
    expiresInSeconds: number,
  ): Promise<SignedStorageUrl>;
  abstract deleteKnownStagingObject(objectKey: string): Promise<void>;
}
