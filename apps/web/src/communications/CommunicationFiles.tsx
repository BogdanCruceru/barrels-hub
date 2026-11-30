import { useCallback, useRef, useState } from "react";
import type { MediaItem, SignedDownloadResponseDto } from "@barrels/contracts";
import { AttachmentGallery } from "../attachments/AttachmentGallery";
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
  const [error, setError] = useState("");
  const [sharing, setSharing] = useState<File>();
  const pending = useRef(false);
  const [loading, setLoading] = useState(false);
  const nativeShare =
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [new File([], "document.pdf", { type: "application/pdf" })] });
  const signed = useCallback(
    (t: string, media: string, thumb = false) =>
      communicationApi<SignedDownloadResponseDto>(
        t,
        "/" + id + "/media/" + media + "/download" + (thumb ? "?thumbnail=true" : ""),
      ),
    [id],
  );
  const thumbnail = useCallback((t: string, media: string) => signed(t, media, true), [signed]);
  async function download(item: MediaItem, share = false) {
    if (pending.current) return;
    pending.current = true;
    setLoading(true);
    try {
      setError("");
      const { url } = await signed(token, item.id);
      const response = await fetch(url, {
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      if (!response.ok) throw Error();
      const blob = await response.blob();
      if (blob.size !== item.bytes) throw Error();
      if (share) {
        const file = new File([blob], item.filename, { type: "application/pdf" });
        if (!navigator.canShare({ files: [file] })) throw Error();
        if (navigator.userActivation?.isActive) await navigator.share({ files: [file] });
        else setSharing(file);
        return;
      }
      const link = document.createElement("a"),
        handle = URL.createObjectURL(new Blob([blob], { type: "application/octet-stream" }));
      link.href = handle;
      link.download = item.filename;
      link.rel = "noopener";
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(handle), 60000);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError"))
        setError("Documentul nu a putut fi preluat. Reîncearcă.");
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }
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
      {items
        .filter((item) => item.kind === "PDF")
        .map((item) => (
          <div className="communication-pdf" key={item.id}>
            <button
              type="button"
              className="secondary communication-document"
              disabled={loading}
              onClick={() => void download(item)}
              aria-label={"Descarcă " + item.filename}
            >
              <b aria-hidden="true">PDF</b>
              <span>{item.filename}</span>
              <small>
                {new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 1 }).format(
                  item.bytes / 1024,
                )}{" "}
                KiB · Descarcă
              </small>
            </button>
            {nativeShare && (
              <button
                type="button"
                className="secondary compact"
                aria-label={"Partajează " + item.filename}
                disabled={loading}
                onClick={() => void download(item, true)}
              >
                Partajează
              </button>
            )}
          </div>
        ))}
      {sharing && (
        <button
          type="button"
          className="secondary compact"
          onClick={() => {
            void navigator
              .share({ files: [sharing] })
              .catch((e: Error) => {
                if (e.name !== "AbortError") setError("Partajarea a eșuat.");
              })
              .finally(() => setSharing(undefined));
          }}
        >
          Deschide meniul de partajare
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
