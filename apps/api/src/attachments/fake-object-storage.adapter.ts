import {
  type ObjectHead,
  ObjectReadLimitExceededError,
  type ObjectReadOptions,
  ObjectStoragePort,
  type SignedStorageUrl,
} from "./object-storage.port";

interface FakeObject {
  content: Uint8Array;
  contentType: string;
}

export class FakeObjectStorageAdapter extends ObjectStoragePort {
  private readonly deletedStagingKeys: string[] = [];
  private readonly normalizedWriteCounts = new Map<string, number>();
  private readonly objects = new Map<string, FakeObject>();

  async createSignedUpload(objectKey: string): Promise<SignedStorageUrl> {
    return { url: `https://storage.invalid/upload/${encodeURIComponent(objectKey)}` };
  }

  async head(objectKey: string): Promise<ObjectHead | null> {
    const object = this.objects.get(objectKey);
    return object
      ? { contentType: object.contentType, sizeBytes: object.content.byteLength }
      : null;
  }

  async read(objectKey: string, options: ObjectReadOptions): Promise<Uint8Array> {
    const object = this.objects.get(objectKey);
    if (!object) throw new Error("Obiectul fake nu există.");
    if (object.content.byteLength > options.maxBytes) {
      throw new ObjectReadLimitExceededError();
    }
    return object.content.slice();
  }

  async writeNormalized(
    objectKey: string,
    content: Uint8Array,
    contentType: string,
  ): Promise<void> {
    this.objects.set(objectKey, { content: content.slice(), contentType });
    this.normalizedWriteCounts.set(objectKey, (this.normalizedWriteCounts.get(objectKey) ?? 0) + 1);
  }

  async createSignedDownload(
    objectKey: string,
    expiresInSeconds: number,
  ): Promise<SignedStorageUrl> {
    if (!this.objects.has(objectKey)) throw new Error("Obiectul fake nu există.");
    return {
      url: `https://storage.invalid/download/${encodeURIComponent(objectKey)}?expires=${expiresInSeconds}`,
    };
  }

  async deleteKnownStagingObject(objectKey: string): Promise<void> {
    if (!objectKey.startsWith("quarantine/")) {
      throw new Error("Doar un staging object cunoscut poate fi șters prin această operație.");
    }
    this.objects.delete(objectKey);
    this.deletedStagingKeys.push(objectKey);
  }

  seed(objectKey: string, content: Uint8Array, contentType: string): void {
    this.objects.set(objectKey, { content: content.slice(), contentType });
  }

  wasStagingObjectDeleted(objectKey: string): boolean {
    return this.deletedStagingKeys.includes(objectKey);
  }

  normalizedWriteCount(objectKey: string): number {
    return this.normalizedWriteCounts.get(objectKey) ?? 0;
  }
}
