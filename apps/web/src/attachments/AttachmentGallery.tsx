import type { AttachmentDto } from "@barrels/contracts";
import { useEffect, useMemo, useState } from "react";
import { getAttachmentDownload } from "../api";
import {
  attachmentRoleLabels,
  attachmentStatusLabels,
  attachmentNeedsDownload,
  canRefreshSignedDownload,
  groupAttachmentsByRole,
} from "./attachment-ui-policy";

type SignedDownload = Awaited<ReturnType<typeof getAttachmentDownload>>;

const inFlightSignedDownloads = new Map<
  string,
  { promise: Promise<SignedDownload>; token: string }
>();

export function getAttachmentDownloadForDisplay(
  token: string,
  attachmentId: string,
  displayAttempt = 0,
): Promise<SignedDownload> {
  const requestKey = `${attachmentId}:${displayAttempt}`;
  const existing = inFlightSignedDownloads.get(requestKey);
  if (existing?.token === token) return existing.promise;

  const promise = getAttachmentDownload(token, attachmentId);
  const entry = { promise, token };
  inFlightSignedDownloads.set(requestKey, entry);
  void promise.then(
    () => {
      if (inFlightSignedDownloads.get(requestKey) === entry) {
        inFlightSignedDownloads.delete(requestKey);
      }
    },
    () => {
      if (inFlightSignedDownloads.get(requestKey) === entry) {
        inFlightSignedDownloads.delete(requestKey);
      }
    },
  );
  return promise;
}

export function resetInFlightSignedDownloadsForTests(): void {
  inFlightSignedDownloads.clear();
}

export class SignedAttachmentImageController {
  private displayAttempt = 0;
  private generation = 0;
  private mounted = false;
  private refreshCount = 0;

  constructor(
    private readonly input: {
      attachmentId: string;
      setError(error: boolean): void;
      setUrl(url: string | undefined): void;
      token: string;
    },
  ) {}

  mount(): void {
    if (this.mounted) return;
    this.mounted = true;
    this.input.setUrl(undefined);
    this.issueDownload();
  }

  unmount(): void {
    if (!this.mounted) return;
    this.mounted = false;
    this.generation += 1;
  }

  imageError(): void {
    if (!this.mounted) return;
    if (!canRefreshSignedDownload(this.refreshCount)) {
      this.input.setError(true);
      return;
    }
    this.refreshCount += 1;
    this.displayAttempt += 1;
    this.input.setUrl(undefined);
    this.issueDownload();
  }

  private issueDownload(): void {
    this.generation += 1;
    const generation = this.generation;
    this.input.setError(false);
    void getAttachmentDownloadForDisplay(
      this.input.token,
      this.input.attachmentId,
      this.displayAttempt,
    ).then(
      (download) => {
        if (this.mounted && this.generation === generation) this.input.setUrl(download.url);
      },
      () => {
        if (this.mounted && this.generation === generation) this.input.setError(true);
      },
    );
  }
}

interface SignedAttachmentImageViewProps {
  alt: string;
  height?: number;
  onError(): void;
  url: string;
  width?: number;
}

export function SignedAttachmentImageView({
  alt,
  height,
  onError,
  url,
  width,
}: SignedAttachmentImageViewProps): React.JSX.Element {
  return (
    <img
      alt={alt}
      className="attachment-thumbnail"
      decoding="async"
      height={height}
      loading="lazy"
      onError={onError}
      referrerPolicy="no-referrer"
      src={url}
      width={width}
    />
  );
}

function SignedAttachmentImage({
  attachment,
  token,
}: {
  attachment: AttachmentDto;
  token: string;
}): React.JSX.Element {
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState(false);
  const imageController = useMemo(
    () =>
      new SignedAttachmentImageController({
        attachmentId: attachment.id,
        setError,
        setUrl,
        token,
      }),
    [attachment.id, token],
  );

  useEffect(() => {
    imageController.mount();
    return () => {
      imageController.unmount();
    };
  }, [imageController]);

  const alt = attachment.caption
    ? `Fotografie: ${attachment.caption}`
    : attachmentRoleLabels[attachment.role];

  if (error) {
    return <p className="attachment-image-error">Imaginea nu poate fi afișată momentan.</p>;
  }
  if (!url) {
    return (
      <div
        aria-label="Se încarcă fotografia"
        className="attachment-thumbnail-loading"
        role="img"
      />
    );
  }

  return (
    <SignedAttachmentImageView
      alt={alt}
      height={attachment.height}
      onError={() => imageController.imageError()}
      url={url}
      width={attachment.width}
    />
  );
}

function AttachmentItem({
  attachment,
  token,
}: {
  attachment: AttachmentDto;
  token: string;
}): React.JSX.Element {
  return (
    <li className={`attachment-item attachment-status-${attachment.status.toLowerCase()}`}>
      {attachmentNeedsDownload(attachment) ? (
        <SignedAttachmentImage attachment={attachment} token={token} />
      ) : (
        <div aria-hidden="true" className="attachment-status-placeholder">
          {attachment.status === "PROCESSING" || attachment.status === "UPLOADED" ? "…" : "!"}
        </div>
      )}
      <div className="attachment-item-copy">
        <strong>{attachmentStatusLabels[attachment.status]}</strong>
        {attachment.caption ? <span>{attachment.caption}</span> : null}
        {attachment.status === "AVAILABLE" && attachment.width && attachment.height ? (
          <small>
            {attachment.width} × {attachment.height} px
          </small>
        ) : null}
      </div>
    </li>
  );
}

export function AttachmentGallery({
  attachments,
  groupByRole = false,
  token,
}: {
  attachments: AttachmentDto[];
  groupByRole?: boolean;
  token: string;
}): React.JSX.Element {
  if (attachments.length === 0) {
    return <p className="attachment-empty">Nu există fotografii.</p>;
  }

  const groups = groupByRole
    ? groupAttachmentsByRole(attachments)
    : [{ attachments, role: attachments[0]?.role ?? "REPORT" }];

  return (
    <div aria-live="polite" className="attachment-gallery">
      {groups.map((group) => (
        <section className="attachment-role-group" key={group.role}>
          {groupByRole ? <h4>{attachmentRoleLabels[group.role]}</h4> : null}
          <ul aria-label={attachmentRoleLabels[group.role]} className="attachment-list">
            {group.attachments.map((attachment) => (
              <AttachmentItem attachment={attachment} key={attachment.id} token={token} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
