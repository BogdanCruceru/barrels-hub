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

export type ObjectStorageErrorCode =
  | "INVALID_OBJECT_KEY"
  | "OBJECT_NOT_FOUND"
  | "OBJECT_READ_LIMIT_EXCEEDED"
  | "STORAGE_CONFIGURATION_ERROR"
  | "STORAGE_DELETE_FAILED"
  | "STORAGE_READ_FAILED"
  | "STORAGE_WRITE_FAILED";

export class ObjectStorageError extends Error {
  constructor(
    readonly code: ObjectStorageErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "ObjectStorageError";
  }
}

export class InvalidObjectKeyError extends ObjectStorageError {
  constructor(options?: ErrorOptions) {
    super("INVALID_OBJECT_KEY", "Cheia obiectului Storage nu este validă.", options);
    this.name = "InvalidObjectKeyError";
  }
}

export class ObjectNotFoundError extends ObjectStorageError {
  constructor(options?: ErrorOptions) {
    super("OBJECT_NOT_FOUND", "Obiectul Storage nu există.", options);
    this.name = "ObjectNotFoundError";
  }
}

export class ObjectReadLimitExceededError extends ObjectStorageError {
  constructor(options?: ErrorOptions) {
    super(
      "OBJECT_READ_LIMIT_EXCEEDED",
      "Obiectul depășește limita permisă pentru citire.",
      options,
    );
    this.name = "ObjectReadLimitExceededError";
  }
}

export class StorageReadError extends ObjectStorageError {
  constructor(options?: ErrorOptions) {
    super("STORAGE_READ_FAILED", "Citirea obiectului Storage a eșuat.", options);
    this.name = "StorageReadError";
  }
}

export class StorageWriteError extends ObjectStorageError {
  constructor(options?: ErrorOptions) {
    super("STORAGE_WRITE_FAILED", "Scrierea obiectului Storage a eșuat.", options);
    this.name = "StorageWriteError";
  }
}

export class StorageDeleteError extends ObjectStorageError {
  constructor(options?: ErrorOptions) {
    super("STORAGE_DELETE_FAILED", "Ștergerea obiectului Storage a eșuat.", options);
    this.name = "StorageDeleteError";
  }
}

export class StorageConfigurationError extends ObjectStorageError {
  constructor(options?: ErrorOptions) {
    super(
      "STORAGE_CONFIGURATION_ERROR",
      "Configurația serviciului Storage nu este validă.",
      options,
    );
    this.name = "StorageConfigurationError";
  }
}

export abstract class ObjectStoragePort {
  deleteGeneralDraftObjects?(id:string):Promise<void>;
  deleteDraftDocument?(id: string): Promise<void>;
  deleteConversationDraftObjects?(attachmentId: string): Promise<void>;
  abstract createSignedUpload(objectKey: string,sizeBytes?:number): Promise<SignedStorageUrl>;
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
