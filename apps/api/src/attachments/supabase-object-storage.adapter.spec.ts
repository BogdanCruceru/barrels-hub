import { Readable } from "node:stream";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  InvalidObjectKeyError,
  ObjectNotFoundError,
  ObjectReadLimitExceededError,
  StorageConfigurationError,
  StorageDeleteError,
  StorageReadError,
  StorageWriteError,
} from "./object-storage.port";
import {
  ATTACHMENTS_BUCKET,
  createSupabaseS3Client,
  parseSupabaseS3Config,
  SIGNED_DOWNLOAD_TTL_SECONDS,
  SIGNED_UPLOAD_TTL_SECONDS,
  STORAGE_DELETE_TIMEOUT_MS,
  STORAGE_HEAD_TIMEOUT_MS,
  STORAGE_READ_TIMEOUT_MS,
  STORAGE_WRITE_TIMEOUT_MS,
  type StoragePresigner,
  SupabaseObjectStorageAdapter,
  type SupabaseObjectStorageEnvironment,
} from "./supabase-object-storage.adapter";

const attachmentId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const stagingKey = `quarantine/${attachmentId}/raw`;
const jpegKey = `objects/${attachmentId}/attempt-1/image.jpg`;
const pngKey = `objects/${attachmentId}/attempt-3/image.png`;
const environment: Required<SupabaseObjectStorageEnvironment> = {
  SUPABASE_STORAGE_S3_ACCESS_KEY_ID: "storage-access-key",
  SUPABASE_STORAGE_S3_ENDPOINT: "https://project-ref.storage.supabase.co/storage/v1/s3",
  SUPABASE_STORAGE_S3_REGION: "eu-central-1",
  SUPABASE_STORAGE_S3_SECRET_ACCESS_KEY: "storage-secret-key",
};

type SendOptions = { abortSignal?: AbortSignal };

function mockedClient(
  send: (command: unknown, options?: SendOptions) => Promise<unknown>,
): S3Client {
  return { send: vi.fn(send) } as unknown as S3Client;
}

function createAdapter(
  send: (command: unknown, options?: SendOptions) => Promise<unknown>,
  presigner?: StoragePresigner,
): { adapter: SupabaseObjectStorageAdapter; client: S3Client } {
  const client = mockedClient(send);
  return {
    adapter: new SupabaseObjectStorageAdapter(environment, { client, presigner }),
    client,
  };
}

function providerError(name: string, httpStatusCode: number, message = "native provider detail") {
  return Object.assign(new Error(message), { $metadata: { httpStatusCode }, name });
}

function expectCommand<T>(value: unknown, commandType: new (...args: never[]) => T): T {
  expect(value).toBeInstanceOf(commandType);
  return value as T;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("SupabaseObjectStorageAdapter configuration", () => {
  it.each([
    "SUPABASE_STORAGE_S3_ENDPOINT",
    "SUPABASE_STORAGE_S3_REGION",
    "SUPABASE_STORAGE_S3_ACCESS_KEY_ID",
    "SUPABASE_STORAGE_S3_SECRET_ACCESS_KEY",
  ] as const)("rejects missing %s", (key) => {
    expect(
      () => new SupabaseObjectStorageAdapter({ ...environment, [key]: undefined }),
    ).toThrowError(StorageConfigurationError);
  });

  it.each([
    "not-a-url",
    "ftp://project-ref.storage.supabase.co/storage/v1/s3",
    "https://user:password@project-ref.storage.supabase.co/storage/v1/s3",
    "https://project-ref.storage.supabase.co/storage/v1/s3?secret=value",
    "https://project-ref.storage.supabase.co/storage/v1/s3#fragment",
    "https://example.com/storage/v1/s3",
    "https://project-ref.storage.supabase.co/unexpected",
    "http://project-ref.storage.supabase.co/storage/v1/s3",
  ])("rejects unsafe endpoint %s", (endpoint) => {
    expect(
      () =>
        new SupabaseObjectStorageAdapter({
          ...environment,
          SUPABASE_STORAGE_S3_ENDPOINT: endpoint,
        }),
    ).toThrowError(StorageConfigurationError);
  });

  it("allows insecure localhost only through explicit local configuration", () => {
    const local = {
      ...environment,
      SUPABASE_STORAGE_S3_ENDPOINT: "http://127.0.0.1:54321/storage/v1/s3",
    };
    expect(() => new SupabaseObjectStorageAdapter(local)).toThrowError(StorageConfigurationError);
    expect(
      () => new SupabaseObjectStorageAdapter(local, { allowInsecureLocalhost: true }),
    ).not.toThrow();
  });

  it("uses explicit credentials, direct endpoint, forcePathStyle, region, and maxAttempts", async () => {
    const previous = {
      accessKey: process.env.AWS_ACCESS_KEY_ID,
      profile: process.env.AWS_PROFILE,
      secretKey: process.env.AWS_SECRET_ACCESS_KEY,
    };
    process.env.AWS_ACCESS_KEY_ID = "must-not-be-used";
    process.env.AWS_SECRET_ACCESS_KEY = "must-not-be-used";
    process.env.AWS_PROFILE = "must-not-be-used";
    const client = createSupabaseS3Client(parseSupabaseS3Config(environment));
    try {
      await expect(client.config.credentials()).resolves.toMatchObject({
        accessKeyId: environment.SUPABASE_STORAGE_S3_ACCESS_KEY_ID,
        secretAccessKey: environment.SUPABASE_STORAGE_S3_SECRET_ACCESS_KEY,
      });
      await expect(client.config.region()).resolves.toBe(environment.SUPABASE_STORAGE_S3_REGION);
      await expect(client.config.maxAttempts()).resolves.toBe(2);
      expect(client.config.forcePathStyle).toBe(true);
    } finally {
      client.destroy();
      if (previous.accessKey === undefined) delete process.env.AWS_ACCESS_KEY_ID;
      else process.env.AWS_ACCESS_KEY_ID = previous.accessKey;
      if (previous.secretKey === undefined) delete process.env.AWS_SECRET_ACCESS_KEY;
      else process.env.AWS_SECRET_ACCESS_KEY = previous.secretKey;
      if (previous.profile === undefined) delete process.env.AWS_PROFILE;
      else process.env.AWS_PROFILE = previous.profile;
    }
  });
});

describe("SupabaseObjectStorageAdapter key validation", () => {
  const invalidKeys = [
    "",
    `/quarantine/${attachmentId}/raw`,
    `quarantine/${attachmentId}/raw/`,
    "quarantine/../raw",
    `quarantine\\${attachmentId}\\raw`,
    `quarantine/${attachmentId}/%72aw`,
    `https://example.test/quarantine/${attachmentId}/raw`,
    `${stagingKey}?download=1`,
    `${stagingKey}#fragment`,
    `quarantine/${attachmentId}/extra/raw`,
    `objects/${attachmentId}/attempt-1/image.webp`,
    `objects/${attachmentId.toUpperCase()}/attempt-1/image.jpg`,
    `objects/${attachmentId}/attempt-0/image.jpg`,
    `objects/${attachmentId}/attempt-01/image.jpg`,
    `objects/${attachmentId}/attempt-4/image.jpg`,
    `objects/${attachmentId}/attempt--1/image.jpg`,
    `objects/${attachmentId}/attempt-1/extra/image.jpg`,
    `quarantine/${attachmentId}/raw\u0000`,
  ];

  it.each(invalidKeys)("rejects invalid key %s", async (key) => {
    const { adapter, client } = createAdapter(async () => ({}));
    await expect(adapter.head(key)).rejects.toBeInstanceOf(InvalidObjectKeyError);
    expect(client.send).not.toHaveBeenCalled();
  });

  it("accepts canonical staging, JPEG, and PNG keys for head", async () => {
    const { adapter, client } = createAdapter(async () => ({ ContentLength: 1 }));
    await adapter.head(stagingKey);
    await adapter.head(jpegKey);
    await adapter.head(pngKey);
    expect(client.send).toHaveBeenCalledTimes(3);
  });

  it("enforces operation-specific key kinds", async () => {
    const { adapter, client } = createAdapter(
      async () => ({}),
      async () => "https://signed",
    );
    await expect(adapter.read(jpegKey, { maxBytes: 10 })).rejects.toBeInstanceOf(
      InvalidObjectKeyError,
    );
    await expect(adapter.deleteKnownStagingObject(pngKey)).rejects.toBeInstanceOf(
      InvalidObjectKeyError,
    );
    await expect(
      adapter.writeNormalized(stagingKey, new Uint8Array([1]), "image/jpeg"),
    ).rejects.toBeInstanceOf(InvalidObjectKeyError);
    await expect(adapter.createSignedUpload(jpegKey)).rejects.toBeInstanceOf(InvalidObjectKeyError);
    await expect(adapter.createSignedDownload(stagingKey, 60)).rejects.toBeInstanceOf(
      InvalidObjectKeyError,
    );
    expect(client.send).not.toHaveBeenCalled();
  });
});

describe("SupabaseObjectStorageAdapter head", () => {
  it("returns only required metadata and uses the fixed bucket and exact key", async () => {
    const { adapter, client } = createAdapter(async () => ({
      ContentLength: 123,
      ContentType: "image/jpeg",
      ETag: "must-not-leak",
    }));

    await expect(adapter.head(jpegKey)).resolves.toEqual({
      contentType: "image/jpeg",
      sizeBytes: 123,
    });
    const command = expectCommand(vi.mocked(client.send).mock.calls[0]?.[0], HeadObjectCommand);
    expect(command.input).toEqual({ Bucket: ATTACHMENTS_BUCKET, Key: jpegKey });
    expect(vi.mocked(client.send).mock.calls[0]?.[1]).toMatchObject({
      abortSignal: expect.any(AbortSignal),
    });
  });

  it("maps not found to null", async () => {
    const { adapter } = createAdapter(async () => {
      throw providerError("NotFound", 404);
    });
    await expect(adapter.head(stagingKey)).resolves.toBeNull();
  });

  it("sanitizes provider failures", async () => {
    const { adapter } = createAdapter(async () => {
      throw providerError("AccessDenied", 403, "provider-secret-detail");
    });
    const action = adapter.head(stagingKey);
    await expect(action).rejects.toBeInstanceOf(StorageReadError);
    await expect(action).rejects.not.toThrow("provider-secret-detail");
  });

  it("aborts head after the exact timeout", async () => {
    vi.useFakeTimers();
    let aborted = false;
    const { adapter } = createAdapter(
      (_command, options) =>
        new Promise((_resolve, reject) => {
          options?.abortSignal?.addEventListener("abort", () => {
            aborted = true;
            reject(new Error("native timeout"));
          });
        }),
    );
    const action = adapter.head(stagingKey);
    const rejection = expect(action).rejects.toBeInstanceOf(StorageReadError);
    await vi.advanceTimersByTimeAsync(STORAGE_HEAD_TIMEOUT_MS);
    await rejection;
    expect(aborted).toBe(true);
  });
});

describe("SupabaseObjectStorageAdapter bounded streaming read", () => {
  it("reads a Node Readable below the limit", async () => {
    const stream = Readable.from([Buffer.from([1, 2]), Buffer.from([3])]);
    const { adapter, client } = createAdapter(async () => ({
      Body: stream,
      ContentLength: 3,
    }));

    await expect(adapter.read(stagingKey, { maxBytes: 4 })).resolves.toEqual(
      new Uint8Array([1, 2, 3]),
    );
    const command = expectCommand(vi.mocked(client.send).mock.calls[0]?.[0], GetObjectCommand);
    expect(command.input).toEqual({
      Bucket: ATTACHMENTS_BUCKET,
      Key: stagingKey,
      Range: "bytes=0-4",
    });
  });

  it("accepts exactly maxBytes", async () => {
    const { adapter } = createAdapter(async () => ({
      Body: Readable.from([Buffer.from([1, 2, 3, 4])]),
      ContentLength: 4,
    }));
    await expect(adapter.read(stagingKey, { maxBytes: 4 })).resolves.toHaveLength(4);
  });

  it("rejects maxBytes + 1 from ContentLength before consuming the body", async () => {
    const stream = Readable.from([Buffer.alloc(5)]);
    const destroy = vi.spyOn(stream, "destroy");
    const { adapter } = createAdapter(async () => ({ Body: stream, ContentLength: 5 }));

    await expect(adapter.read(stagingKey, { maxBytes: 4 })).rejects.toBeInstanceOf(
      ObjectReadLimitExceededError,
    );
    expect(destroy).toHaveBeenCalled();
    expect(stream.readableDidRead).toBe(false);
  });

  it("rejects an oversized total from ContentRange", async () => {
    const stream = Readable.from([Buffer.alloc(4)]);
    const destroy = vi.spyOn(stream, "destroy");
    const { adapter } = createAdapter(async () => ({
      Body: stream,
      ContentLength: 4,
      ContentRange: "bytes 0-3/5",
    }));

    await expect(adapter.read(stagingKey, { maxBytes: 4 })).rejects.toBeInstanceOf(
      ObjectReadLimitExceededError,
    );
    expect(destroy).toHaveBeenCalled();
  });

  it("bounds an oversized stream without useful length metadata", async () => {
    const stream = Readable.from([Buffer.alloc(100)]);
    const destroy = vi.spyOn(stream, "destroy");
    const { adapter } = createAdapter(async () => ({ Body: stream }));

    await expect(adapter.read(stagingKey, { maxBytes: 4 })).rejects.toBeInstanceOf(
      ObjectReadLimitExceededError,
    );
    expect(destroy).toHaveBeenCalled();
  });

  it("detects a provider that ignores Range and aborts at maxBytes + 1", async () => {
    const stream = Readable.from([Buffer.from([1, 2]), Buffer.from([3, 4, 5, 6, 7])]);
    const destroy = vi.spyOn(stream, "destroy");
    let signal: AbortSignal | undefined;
    const { adapter, client } = createAdapter(async (_command, options) => {
      signal = options?.abortSignal;
      return { Body: stream };
    });

    await expect(adapter.read(stagingKey, { maxBytes: 4 })).rejects.toBeInstanceOf(
      ObjectReadLimitExceededError,
    );
    expect(signal?.aborted).toBe(true);
    expect(destroy).toHaveBeenCalled();
    const command = expectCommand(vi.mocked(client.send).mock.calls[0]?.[0], GetObjectCommand);
    expect(command.input.Range).toBe("bytes=0-4");
  });

  it("aborts and destroys a stalled stream after the exact read timeout", async () => {
    vi.useFakeTimers();
    const stream = new Readable({ read() {} });
    const destroy = vi.spyOn(stream, "destroy");
    let signal: AbortSignal | undefined;
    const { adapter } = createAdapter(async (_command, options) => {
      signal = options?.abortSignal;
      signal?.addEventListener("abort", () => stream.destroy(new Error("aborted")));
      return { Body: stream };
    });

    const action = adapter.read(stagingKey, { maxBytes: 4 });
    const rejection = expect(action).rejects.toBeInstanceOf(StorageReadError);
    await vi.advanceTimersByTimeAsync(STORAGE_READ_TIMEOUT_MS);
    await rejection;
    expect(signal?.aborted).toBe(true);
    expect(destroy).toHaveBeenCalled();
  });

  it("maps not found and sanitizes provider errors", async () => {
    const missing = createAdapter(async () => {
      throw providerError("NoSuchKey", 404);
    }).adapter;
    await expect(missing.read(stagingKey, { maxBytes: 4 })).rejects.toBeInstanceOf(
      ObjectNotFoundError,
    );

    const failed = createAdapter(async () => {
      throw providerError("InternalError", 500, "raw-provider-body");
    }).adapter;
    const action = failed.read(stagingKey, { maxBytes: 4 });
    await expect(action).rejects.toBeInstanceOf(StorageReadError);
    await expect(action).rejects.not.toThrow("raw-provider-body");
  });

  it("rejects an unsupported non-Node response body", async () => {
    const { adapter } = createAdapter(async () => ({ Body: new Uint8Array([1]) }));
    await expect(adapter.read(stagingKey, { maxBytes: 4 })).rejects.toBeInstanceOf(
      StorageReadError,
    );
  });
});

describe("SupabaseObjectStorageAdapter normalized write", () => {
  it.each([
    [jpegKey, "image/jpeg"],
    [pngKey, "image/png"],
  ] as const)("writes %s with exact metadata and timeout", async (key, contentType) => {
    const { adapter, client } = createAdapter(async () => ({}));
    const bytes = new Uint8Array([1, 2, 3]);

    await adapter.writeNormalized(key, bytes, contentType);
    const command = expectCommand(vi.mocked(client.send).mock.calls[0]?.[0], PutObjectCommand);
    expect(command.input).toEqual({
      Body: bytes,
      Bucket: ATTACHMENTS_BUCKET,
      CacheControl: "private, no-store",
      ContentLength: 3,
      ContentType: contentType,
      Key: key,
    });
  });

  it("uses overwrite/upsert semantics by sending the same exact key again", async () => {
    const { adapter, client } = createAdapter(async () => ({}));
    await adapter.writeNormalized(jpegKey, new Uint8Array([1]), "image/jpeg");
    await adapter.writeNormalized(jpegKey, new Uint8Array([2]), "image/jpeg");

    expect(client.send).toHaveBeenCalledTimes(2);
    for (const call of vi.mocked(client.send).mock.calls) {
      expect(expectCommand(call[0], PutObjectCommand).input.Key).toBe(jpegKey);
    }
  });

  it("rejects unsupported normalized MIME without contacting Storage", async () => {
    const { adapter, client } = createAdapter(async () => ({}));
    await expect(
      adapter.writeNormalized(jpegKey, new Uint8Array([1]), "image/webp"),
    ).rejects.toBeInstanceOf(StorageWriteError);
    expect(client.send).not.toHaveBeenCalled();
  });

  it("sanitizes provider failures and aborts after the exact timeout", async () => {
    const failed = createAdapter(async () => {
      throw new Error("raw-provider-body");
    }).adapter;
    const failure = failed.writeNormalized(jpegKey, new Uint8Array([1]), "image/jpeg");
    await expect(failure).rejects.toBeInstanceOf(StorageWriteError);
    await expect(failure).rejects.not.toThrow("raw-provider-body");

    vi.useFakeTimers();
    let aborted = false;
    const timed = createAdapter(
      (_command, options) =>
        new Promise((_resolve, reject) => {
          options?.abortSignal?.addEventListener("abort", () => {
            aborted = true;
            reject(new Error("native timeout"));
          });
        }),
    ).adapter;
    const timeout = timed.writeNormalized(jpegKey, new Uint8Array([1]), "image/jpeg");
    const rejection = expect(timeout).rejects.toBeInstanceOf(StorageWriteError);
    await vi.advanceTimersByTimeAsync(STORAGE_WRITE_TIMEOUT_MS);
    await rejection;
    expect(aborted).toBe(true);
  });
});

describe("SupabaseObjectStorageAdapter exact-key delete", () => {
  it("deletes only the exact staging key and treats absence as success", async () => {
    const { adapter, client } = createAdapter(async () => ({}));
    await adapter.deleteKnownStagingObject(stagingKey);
    const command = expectCommand(vi.mocked(client.send).mock.calls[0]?.[0], DeleteObjectCommand);
    expect(command.input).toEqual({ Bucket: ATTACHMENTS_BUCKET, Key: stagingKey });

    const missing = createAdapter(async () => {
      throw providerError("NotFound", 404);
    }).adapter;
    await expect(missing.deleteKnownStagingObject(stagingKey)).resolves.toBeUndefined();
  });

  it("sanitizes provider failures and aborts after the exact timeout", async () => {
    const failed = createAdapter(async () => {
      throw new Error("raw-provider-body");
    }).adapter;
    const failure = failed.deleteKnownStagingObject(stagingKey);
    await expect(failure).rejects.toBeInstanceOf(StorageDeleteError);
    await expect(failure).rejects.not.toThrow("raw-provider-body");

    vi.useFakeTimers();
    let aborted = false;
    const timed = createAdapter(
      (_command, options) =>
        new Promise((_resolve, reject) => {
          options?.abortSignal?.addEventListener("abort", () => {
            aborted = true;
            reject(new Error("native timeout"));
          });
        }),
    ).adapter;
    const timeout = timed.deleteKnownStagingObject(stagingKey);
    const rejection = expect(timeout).rejects.toBeInstanceOf(StorageDeleteError);
    await vi.advanceTimersByTimeAsync(STORAGE_DELETE_TIMEOUT_MS);
    await rejection;
    expect(aborted).toBe(true);
  });
});

describe("SupabaseObjectStorageAdapter signed URLs", () => {
  it("presigns an exact staging PutObject with controlled upload TTL", async () => {
    const presigner = vi.fn<StoragePresigner>().mockResolvedValue("https://signed-upload");
    const { adapter, client } = createAdapter(async () => ({}), presigner);

    await expect(adapter.createSignedUpload(stagingKey)).resolves.toEqual({
      url: "https://signed-upload",
    });
    expect(presigner).toHaveBeenCalledWith(client, expect.any(PutObjectCommand), {
      expiresIn: SIGNED_UPLOAD_TTL_SECONDS,
    });
    const command = expectCommand(presigner.mock.calls[0]?.[1], PutObjectCommand);
    expect(command.input).toEqual({ Bucket: ATTACHMENTS_BUCKET, Key: stagingKey });
    expect(command.input.ContentType).toBeUndefined();
  });

  it("presigns exact normalized GetObject with the fixed 60-second TTL", async () => {
    const presigner = vi.fn<StoragePresigner>().mockResolvedValue("https://signed-download");
    const { adapter, client } = createAdapter(async () => ({}), presigner);

    await expect(adapter.createSignedDownload(pngKey, 60)).resolves.toEqual({
      url: "https://signed-download",
    });
    expect(presigner).toHaveBeenCalledWith(client, expect.any(GetObjectCommand), {
      expiresIn: SIGNED_DOWNLOAD_TTL_SECONDS,
    });
    expect(expectCommand(presigner.mock.calls[0]?.[1], GetObjectCommand).input).toEqual({
      Bucket: ATTACHMENTS_BUCKET,
      Key: pngKey,
    });
    await expect(adapter.createSignedDownload(pngKey, 61)).rejects.toBeInstanceOf(
      StorageConfigurationError,
    );
  });

  it("sanitizes presigner failures without exposing the secret", async () => {
    const presigner = vi
      .fn<StoragePresigner>()
      .mockRejectedValue(
        new Error(`provider ${environment.SUPABASE_STORAGE_S3_SECRET_ACCESS_KEY}`),
      );
    const { adapter } = createAdapter(async () => ({}), presigner);
    const upload = adapter.createSignedUpload(stagingKey);
    await expect(upload).rejects.toBeInstanceOf(StorageWriteError);
    await expect(upload).rejects.not.toThrow(environment.SUPABASE_STORAGE_S3_SECRET_ACCESS_KEY);

    const download = adapter.createSignedDownload(jpegKey, 60);
    await expect(download).rejects.toBeInstanceOf(StorageReadError);
    await expect(download).rejects.not.toThrow(environment.SUPABASE_STORAGE_S3_SECRET_ACCESS_KEY);
  });
});
