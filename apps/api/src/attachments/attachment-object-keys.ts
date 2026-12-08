import { MAX_PROCESSING_ATTEMPTS } from "./attachment-processing.policy";
import type { CanonicalImageMediaType } from "./image-processor.port";

const canonicalUuidSource =
  "[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const canonicalUuidPattern = new RegExp(`^${canonicalUuidSource}$`, "u");
const documentKeyPattern = new RegExp(`^objects/${canonicalUuidSource}/document\\.pdf$`, "u");
const stagingKeyPattern = new RegExp(`^quarantine/${canonicalUuidSource}/raw$`, "u");
const normalizedKeyPattern = new RegExp(
  `^objects/${canonicalUuidSource}/attempt-([1-${MAX_PROCESSING_ATTEMPTS}])/image\\.(?:jpg|png)$`,
  "u",
);

export function isCanonicalAttachmentId(value: string): boolean {
  return canonicalUuidPattern.test(value);
}

export function stagingObjectKey(attachmentId: string): string {
  if (!isCanonicalAttachmentId(attachmentId)) throw new Error("INVALID_ATTACHMENT_ID");
  return `quarantine/${attachmentId}/raw`;
}

export function normalizedObjectKey(
  attachmentId: string,
  processingAttempt: number,
  mediaType: CanonicalImageMediaType,
): string {
  if (!isCanonicalAttachmentId(attachmentId)) throw new Error("INVALID_ATTACHMENT_ID");
  if (
    !Number.isSafeInteger(processingAttempt) ||
    processingAttempt < 1 ||
    processingAttempt > MAX_PROCESSING_ATTEMPTS
  ) {
    throw new Error("INVALID_PROCESSING_ATTEMPT");
  }
  return `objects/${attachmentId}/attempt-${processingAttempt}/image.${
    mediaType === "image/png" ? "png" : "jpg"
  }`;
}

export function isStagingObjectKey(objectKey: string): boolean {
  return stagingKeyPattern.test(objectKey);
}

export function isNormalizedObjectKey(objectKey: string): boolean {
  return normalizedKeyPattern.test(objectKey) || isDocumentObjectKey(objectKey);
}

export function documentObjectKey(id: string): string {
  if (!isCanonicalAttachmentId(id)) throw new Error("INVALID_ATTACHMENT_ID");
  return `objects/${id}/document.pdf`;
}

export function isDocumentObjectKey(objectKey: string): boolean {
  return documentKeyPattern.test(objectKey);
}

export function conversationObjectKey(id: string, thumbnail = false): string {
  if (!isCanonicalAttachmentId(id)) throw new Error("INVALID_ATTACHMENT_ID");
  return `conversation/${id}/${thumbnail ? "thumbnail.jpg" : "image"}`;
}
export function isConversationObjectKey(key: string): boolean {
  const [prefix,id,name,...rest]=key.split("/");
  return prefix==="conversation" && !!id && isCanonicalAttachmentId(id) && !rest.length && (name==="image" || name==="thumbnail.jpg");
}
