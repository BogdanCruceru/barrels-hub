import type { SignedDownloadResponseDto } from "@barrels/contracts";
import { getAttachmentThumbnail } from "../api";

const maxBytes = 12 * 1024;
const cache = new Map<string, { expires: number; bytes: Promise<string> }>();
let cacheOwner: string | undefined;

async function readThumbnail(url: string): Promise<string> {
  const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
  if (!response.ok || Number(response.headers.get("content-length")) > maxBytes) throw new Error("Thumbnail unavailable");
  const blob = await response.blob();
  if (blob.size > maxBytes || blob.size === 0) throw new Error("Invalid thumbnail");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Thumbnail unavailable"));
    reader.readAsDataURL(blob);
  });
}

// Recheck access even when the authorized view already downloaded these immutable bytes.
export async function conversationThumbnail(token: string, id: string): Promise<SignedDownloadResponseDto> {
  const signed = await getAttachmentThumbnail(token, id);
  if (cacheOwner !== token) {
    cache.clear();
    cacheOwner = token;
  }
  let entry = cache.get(id);
  if (!entry || entry.expires <= Date.now()) {
    if (cache.size >= 10) cache.delete(cache.keys().next().value!);
    entry = { expires: Date.now() + Math.min(signed.expiresInSeconds, 60) * 1000, bytes: readThumbnail(signed.url) };
    cache.set(id, entry);
  }
  try {
    return { ...signed, url: await entry.bytes };
  } catch {
    if (cache.get(id) === entry) cache.delete(id);
    return signed; // A private image element can still display a valid ticket when fetch CORS is unavailable.
  }
}
