import { isPdfSelection, MAX_REQUEST_ATTACHMENTS, validateSelectedFile } from "../attachments/attachment-file-selection";
import { readShareOwner, storeSharedBatch } from "./inbox";
import { shareFilesField, type ShareResult } from "./protocol";

const maxBytes = 40 * 1024 * 1024;
const maxBodyBytes = maxBytes + 256 * 1024; // Multipart headers and boundaries.

export async function receiveSharedFiles(request: Request): Promise<ShareResult> {
  const contentType = request.headers.get("content-type");
  if (!contentType?.toLowerCase().startsWith("multipart/form-data;") || !request.body) return { error: "format" };
  if (Number(request.headers.get("content-length")) > maxBodyBytes) return { error: "limit" };
  const owner = await readShareOwner();
  if (!owner?.userId) return { error: "session" };

  let bytes = 0;
  const bounded = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytes += chunk.byteLength;
      if (bytes > maxBodyBytes) controller.error(new RangeError());
      else controller.enqueue(chunk);
    },
  }));
  let received: File[];
  try {
    const form = await new Response(bounded, { headers: { "Content-Type": contentType } }).formData();
    received = form.getAll(shareFilesField).filter((value): value is File => typeof value !== "string");
  } catch {
    return { error: bytes > maxBodyBytes ? "limit" : "format" };
  }
  if (received.length > MAX_REQUEST_ATTACHMENTS || received.reduce((size, file) => size + file.size, 0) > maxBytes) {
    return { error: "limit" };
  }
  const accepted = received.filter(file => !validateSelectedFile(file, isPdfSelection(file)));
  if (accepted.length === 0) return { error: "format" };
  return storeSharedBatch(owner, accepted, received.length - accepted.length);
}
