import { ObjectStoragePort, type ObjectHead, type SignedStorageUrl } from "./object-storage.port";

interface FakeObject {
  content: Uint8Array;
  contentType: string;
}

export class FakeObjectStorageAdapter extends ObjectStoragePort {
  private readonly deletedStagingKeys: string[] = [];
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

  async read(objectKey: string): Promise<Uint8Array> {
    const object = this.objects.get(objectKey);
    if (!object) throw new Error("Obiectul fake nu există.");
    return object.content.slice();
  }

  async writeNormalized(
    objectKey: string,
    content: Uint8Array,
    contentType: string,
  ): Promise<void> {
    if (this.objects.has(objectKey)) throw new Error("Obiectul fake există deja.");
    this.objects.set(objectKey, { content: content.slice(), contentType });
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
}
