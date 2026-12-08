import { useCallback } from "react";
import type { MediaItem, SignedDownloadResponseDto } from "@barrels/contracts";
import { AttachmentGallery } from "../attachments/AttachmentGallery";
import { PdfDocument } from "../attachments/PdfDocument";
import { communicationApi } from "../api";

export function CommunicationFiles({
  token,
  id,
  items,
}: {
  token: string;
  id: string;
  items: MediaItem[];
}) {
  const signed = useCallback(
    (t: string, media: string, thumb = false) =>
      communicationApi<SignedDownloadResponseDto>(
        t,
        "/" + id + "/media/" + media + "/download" + (thumb ? "?thumbnail=true" : ""),
      ),
    [id],
  );
  const thumbnail = useCallback((t: string, media: string) => signed(t, media, true), [signed]);
  const photos = items
    .filter((item) => item.kind === "PHOTO")
    .map((item) => ({
      id: item.id,
      role: "CONVERSATION" as const,
      status: "AVAILABLE" as const,
      declaredSizeBytes: item.bytes,
      declaredMimeType: "image/*",
      uploadedByUserId: item.owner,
      createdAt: item.at,
      updatedAt: item.at,
      caption: item.filename,
    }));
  return (
    <div className="communication-files">
      {photos.length > 0 && (
        <AttachmentGallery
          ariaLabel="Fotografii"
          token={token}
          attachments={photos}
          downloadResolver={signed}
          thumbnailResolver={thumbnail}
          downloadScope={"general-" + id}
        />
      )}
      {items.filter((item) => item.kind === "PDF").map((item) => (
        <PdfDocument key={item.id} id={item.id} token={token} filename={item.filename} bytes={item.bytes} downloadResolver={signed} />
      ))}
    </div>
  );
}
