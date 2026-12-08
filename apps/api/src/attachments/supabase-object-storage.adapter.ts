import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {generalKey,generalKeyName} from "../communications/communication-keys";
import { conversationObjectKey, documentObjectKey, isConversationObjectKey, isDocumentObjectKey, isNormalizedObjectKey, isStagingObjectKey } from "./attachment-object-keys";
import {
  InvalidObjectKeyError,
  type ObjectHead,
  ObjectNotFoundError,
  ObjectReadLimitExceededError,
  type ObjectReadOptions,
  ObjectStorageError,
  ObjectStoragePort,
  type SignedStorageUrl,
  StorageConfigurationError,
  StorageDeleteError,
  StorageReadError,
  StorageWriteError,
} from "./object-storage.port";

export const ATTACHMENTS_BUCKET = "barrels-hub-attachments";
export const SIGNED_UPLOAD_TTL_SECONDS = 600;
export const SIGNED_DOWNLOAD_TTL_SECONDS = 60;
export const STORAGE_READ_TIMEOUT_MS = 20_000;
export const STORAGE_WRITE_TIMEOUT_MS = 30_000;
export const STORAGE_HEAD_TIMEOUT_MS = 10_000;
export const STORAGE_DELETE_TIMEOUT_MS = 10_000;

export interface SupabaseObjectStorageEnvironment {
  SUPABASE_STORAGE_S3_ACCESS_KEY_ID?: string;
  SUPABASE_STORAGE_S3_ENDPOINT?: string;
  SUPABASE_STORAGE_S3_REGION?: string;
  SUPABASE_STORAGE_S3_SECRET_ACCESS_KEY?: string;
}

export type StoragePresigner = (
  client: S3Client,
  command: GetObjectCommand | PutObjectCommand,
  options: { expiresIn: number },
) => Promise<string>;

export interface SupabaseObjectStorageAdapterDependencies {
  allowInsecureLocalhost?: boolean;
  client?: S3Client;
  presigner?: StoragePresigner;
}

interface SupabaseS3Config {
  accessKeyId: string;
  endpoint: string;
  region: string;
  secretAccessKey: string;
}

type AttachmentObjectKind = "normalized" | "staging";

interface NodeReadableBody extends AsyncIterable<Uint8Array> {
  destroy(error?: Error): void;
}

function hasControlCharacters(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint !== undefined && (codePoint <= 31 || codePoint === 127)) return true;
  }
  return false;
}

function requiredConfigurationValue(value: string | undefined): string {
  if (!value || value.trim() !== value || hasControlCharacters(value)) {
    throw new StorageConfigurationError();
  }
  return value;
}

function isLocalHostname(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

function validatedEndpoint(endpointValue: string, allowInsecureLocalhost: boolean): string {
  let endpoint: URL;
  try {
    endpoint = new URL(endpointValue);
  } catch (error) {
    throw new StorageConfigurationError({ cause: error });
  }

  if (
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    !["http:", "https:"].includes(endpoint.protocol)
  ) {
    throw new StorageConfigurationError();
  }

  const local = isLocalHostname(endpoint.hostname);
  if (endpoint.protocol === "http:" && !(local && allowInsecureLocalhost)) {
    throw new StorageConfigurationError();
  }
  if (!local && endpoint.hostname !== endpoint.hostname.toLowerCase()) {
    throw new StorageConfigurationError();
  }
  if (!local && !/^[a-z0-9-]+\.storage\.supabase\.co$/u.test(endpoint.hostname)) {
    throw new StorageConfigurationError();
  }
  if (!local && endpoint.port) {
    throw new StorageConfigurationError();
  }
  if (endpoint.pathname !== "/storage/v1/s3" && endpoint.pathname !== "/storage/v1/s3/") {
    throw new StorageConfigurationError();
  }

  endpoint.pathname = "/storage/v1/s3";
  return endpoint.toString().replace(/\/$/u, "");
}

export function parseSupabaseS3Config(
  environment: SupabaseObjectStorageEnvironment,
  allowInsecureLocalhost = false,
): SupabaseS3Config {
  const endpoint = validatedEndpoint(
    requiredConfigurationValue(environment.SUPABASE_STORAGE_S3_ENDPOINT),
    allowInsecureLocalhost,
  );
  const region = requiredConfigurationValue(environment.SUPABASE_STORAGE_S3_REGION);
  if (!/^[a-z0-9][a-z0-9-]{0,62}[a-z0-9]$|^[a-z0-9]$/u.test(region)) {
    throw new StorageConfigurationError();
  }

  return {
    accessKeyId: requiredConfigurationValue(environment.SUPABASE_STORAGE_S3_ACCESS_KEY_ID),
    endpoint,
    region,
    secretAccessKey: requiredConfigurationValue(environment.SUPABASE_STORAGE_S3_SECRET_ACCESS_KEY),
  };
}

export function createSupabaseS3Client(config: SupabaseS3Config): S3Client {
  return new S3Client({
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    endpoint: config.endpoint,
    forcePathStyle: true,
    maxAttempts: 2,
    region: config.region,
  });
}

function attachmentObjectKind(objectKey: string): AttachmentObjectKind {
  const general=generalKeyName(objectKey);
  if (general) return general==="raw" ? "staging" : "normalized";
  if (isStagingObjectKey(objectKey)) return "staging";
  if (isNormalizedObjectKey(objectKey) || isConversationObjectKey(objectKey)) return "normalized";
  throw new InvalidObjectKeyError();
}

function requireObjectKey(objectKey: string, allowedKinds: readonly AttachmentObjectKind[]): void {
  if (
    !objectKey ||
    objectKey.startsWith("/") ||
    objectKey.includes("..") ||
    objectKey.includes("\\") ||
    objectKey.includes("%") ||
    objectKey.includes("?") ||
    objectKey.includes("#") ||
    hasControlCharacters(objectKey)
  ) {
    throw new InvalidObjectKeyError();
  }
  if (!allowedKinds.includes(attachmentObjectKind(objectKey))) {
    throw new InvalidObjectKeyError();
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isProviderNotFound(error: unknown): boolean {
  if (!isRecord(error)) return false;
  const metadata = isRecord(error.$metadata) ? error.$metadata : undefined;
  return (
    error.name === "NoSuchKey" || error.name === "NotFound" || metadata?.httpStatusCode === 404
  );
}

function isNodeReadableBody(value: unknown): value is NodeReadableBody {
  if (!isRecord(value)) return false;
  const candidate = value as {
    [Symbol.asyncIterator]?: unknown;
    destroy?: unknown;
  };
  return (
    typeof candidate[Symbol.asyncIterator] === "function" && typeof candidate.destroy === "function"
  );
}

function destroyBody(body: unknown, error?: Error): void {
  if (!isNodeReadableBody(body)) return;
  try {
    body.destroy(error);
  } catch {
    // Stream cleanup is best effort; the stable operation error remains authoritative.
  }
}

function contentRangeTotal(contentRange: string | undefined): number | undefined {
  if (!contentRange) return undefined;
  const match = /^bytes\s+\d+-\d+\/(\d+)$/iu.exec(contentRange);
  if (!match?.[1]) return undefined;
  const total = Number(match[1]);
  return Number.isSafeInteger(total) && total >= 0 ? total : undefined;
}

function validContentLength(value: number | undefined): value is number {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0;
}

async function withTimeout<T>(
  timeoutMs: number,
  operation: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await operation(controller.signal);
  } finally {
    clearTimeout(timeout);
  }
}

const defaultPresigner: StoragePresigner = (client, command, options) =>
  getSignedUrl(client, command, options);

export class SupabaseObjectStorageAdapter extends ObjectStoragePort {
  private readonly client: S3Client;
  private readonly presigner: StoragePresigner;

  constructor(
    environment: SupabaseObjectStorageEnvironment,
    dependencies: SupabaseObjectStorageAdapterDependencies = {},
  ) {
    super();
    const config = parseSupabaseS3Config(environment, dependencies.allowInsecureLocalhost);
    this.client = dependencies.client ?? createSupabaseS3Client(config);
    this.presigner = dependencies.presigner ?? defaultPresigner;
  }

  async createSignedUpload(objectKey: string,sizeBytes?:number): Promise<SignedStorageUrl> {
    requireObjectKey(objectKey, ["staging"]);
    if(generalKeyName(objectKey)==="raw" && (!Number.isSafeInteger(sizeBytes) || sizeBytes!<1 || sizeBytes!>10485760)) throw new StorageWriteError();
    try {
      const url = await this.presigner(
        this.client,
        new PutObjectCommand({ Bucket: ATTACHMENTS_BUCKET, Key: objectKey,ContentLength:sizeBytes }),
        { expiresIn: SIGNED_UPLOAD_TTL_SECONDS },
      );
      return { url };
    } catch (error) {
      throw new StorageWriteError({ cause: error });
    }
  }

  async head(objectKey: string): Promise<ObjectHead | null> {
    requireObjectKey(objectKey, ["normalized", "staging"]);
    try {
      const result = await withTimeout(STORAGE_HEAD_TIMEOUT_MS, (abortSignal) =>
        this.client.send(new HeadObjectCommand({ Bucket: ATTACHMENTS_BUCKET, Key: objectKey }), {
          abortSignal,
        }),
      );
      if (!validContentLength(result.ContentLength)) throw new StorageReadError();
      return {
        contentType: result.ContentType,
        sizeBytes: result.ContentLength,
      };
    } catch (error) {
      if (error instanceof ObjectStorageError) throw error;
      if (isProviderNotFound(error)) return null;
      throw new StorageReadError({ cause: error });
    }
  }

  async read(objectKey: string, options: ObjectReadOptions): Promise<Uint8Array> {
    requireObjectKey(objectKey, ["staging"]);
    if (!Number.isSafeInteger(options.maxBytes) || options.maxBytes < 1) {
      throw new StorageReadError();
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), STORAGE_READ_TIMEOUT_MS);
    let body: unknown;
    let consumed = false;
    try {
      const result = await this.client.send(
        new GetObjectCommand({
          Bucket: ATTACHMENTS_BUCKET,
          Key: objectKey,
          Range: `bytes=0-${options.maxBytes}`,
        }),
        { abortSignal: controller.signal },
      );
      body = result.Body;

      const total = contentRangeTotal(result.ContentRange);
      if (
        (total !== undefined && total > options.maxBytes) ||
        (validContentLength(result.ContentLength) && result.ContentLength > options.maxBytes)
      ) {
        controller.abort();
        destroyBody(body);
        throw new ObjectReadLimitExceededError();
      }
      if (!isNodeReadableBody(body)) throw new StorageReadError();

      const collected = new Uint8Array(options.maxBytes + 1);
      let bytesRead = 0;
      for await (const chunk of body) {
        const writable = Math.min(chunk.byteLength, collected.byteLength - bytesRead);
        if (writable > 0) {
          collected.set(chunk.subarray(0, writable), bytesRead);
          bytesRead += writable;
        }
        if (bytesRead > options.maxBytes || writable < chunk.byteLength) {
          controller.abort();
          destroyBody(body);
          throw new ObjectReadLimitExceededError();
        }
      }
      consumed = true;
      return collected.subarray(0, bytesRead);
    } catch (error) {
      if (error instanceof ObjectStorageError) throw error;
      if (isProviderNotFound(error)) throw new ObjectNotFoundError({ cause: error });
      throw new StorageReadError({ cause: error });
    } finally {
      clearTimeout(timeout);
      if (!consumed) destroyBody(body);
    }
  }

  async writeNormalized(
    objectKey: string,
    content: Uint8Array,
    contentType: string,
  ): Promise<void> {
    requireObjectKey(objectKey, ["normalized"]);
    const pdf = isDocumentObjectKey(objectKey) || generalKeyName(objectKey) === "document.pdf";
    if (pdf ? contentType!=="application/pdf" : contentType !== "image/jpeg" && contentType !== "image/png") {
      throw new StorageWriteError();
    }
    try {
      await withTimeout(STORAGE_WRITE_TIMEOUT_MS, (abortSignal) =>
        this.client.send(
          new PutObjectCommand({
            Body: content,
            Bucket: ATTACHMENTS_BUCKET,
            CacheControl: "private, no-store",
            ContentLength: content.byteLength,
            ContentType: contentType,
            ...(pdf ? {ContentDisposition:"attachment"} : {}),
            Key: objectKey,
          }),
          { abortSignal },
        ),
      );
    } catch (error) {
      if (error instanceof ObjectStorageError) throw error;
      throw new StorageWriteError({ cause: error });
    }
  }

  async createSignedDownload(
    objectKey: string,
    expiresInSeconds: number,
  ): Promise<SignedStorageUrl> {
    requireObjectKey(objectKey, ["normalized"]);
    if (expiresInSeconds !== SIGNED_DOWNLOAD_TTL_SECONDS) {
      throw new StorageConfigurationError();
    }
    try {
      const url = await this.presigner(
        this.client,
        new GetObjectCommand({ Bucket: ATTACHMENTS_BUCKET, Key: objectKey }),
        { expiresIn: SIGNED_DOWNLOAD_TTL_SECONDS },
      );
      return { url };
    } catch (error) {
      throw new StorageReadError({ cause: error });
    }
  }

  async deleteKnownStagingObject(objectKey: string): Promise<void> {
    requireObjectKey(objectKey, ["staging"]);
    return this.deleteExact(objectKey);
  }

  override async deleteGeneralDraftObjects(id:string) {
    for(const name of ["photo","thumbnail.jpg","document.pdf"] as const) await this.deleteExact(generalKey(id,name));
  }

  override async deleteDraftDocument(id: string): Promise<void> {
    await this.deleteExact(documentObjectKey(id));
  }

  override async deleteConversationDraftObjects(id: string): Promise<void> {
    await this.deleteExact(conversationObjectKey(id));
    await this.deleteExact(conversationObjectKey(id,true));
  }

  private async deleteExact(objectKey: string): Promise<void> {
    try {
      await withTimeout(STORAGE_DELETE_TIMEOUT_MS, (abortSignal) =>
        this.client.send(new DeleteObjectCommand({ Bucket: ATTACHMENTS_BUCKET, Key: objectKey }), {
          abortSignal,
        }),
      );
    } catch (error) {
      if (isProviderNotFound(error)) return;
      throw new StorageDeleteError({ cause: error });
    }
  }
}
