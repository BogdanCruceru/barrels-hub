import { isCanonicalAttachmentId } from "../attachments/attachment-object-keys";
export const generalNames = ["raw", "photo", "thumbnail.jpg", "document.pdf"] as const;
export type GeneralName = (typeof generalNames)[number];
export function generalKey(id: string, name: GeneralName) {
  if (!isCanonicalAttachmentId(id)) throw new Error("INVALID_ATTACHMENT_ID");
  return "communications/" + id + "/" + name;
}
export function generalKeyName(key: string): GeneralName | undefined {
  const [prefix, id, name, ...extra] = key.split("/");
  if (prefix !== "communications" || !id || !isCanonicalAttachmentId(id) || extra.length)
    return undefined;
  return generalNames.find((n) => n === name);
}
