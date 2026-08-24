import type { AttachmentDto, SignedDownloadResponseDto } from "@barrels/contracts";
import { useEffect, useMemo, useState } from "react";
import { getAttachmentDownload } from "../api";
import {
  attachmentRoleLabels,
  attachmentStatusLabels,
  attachmentNeedsDownload,
  canRefreshSignedDownload,
  groupAttachmentsByRole,
  groupTaskAttachmentsByCategory,
  taskAttachmentCategoryLabels,
} from "./attachment-ui-policy";

type SignedDownload = Awaited<ReturnType<typeof getAttachmentDownload>>;
export type AttachmentDownloadResolver = (
  token: string,
  attachmentId: string,
) => Promise<SignedDownloadResponseDto>;

const inFlightSignedDownloads = new Map<
  string,
  { promise: Promise<SignedDownload>; token: string }
>();

export function getAttachmentDownloadForDisplay(
  token: string,
  attachmentId: string,
  displayAttempt = 0,
  downloadResolver: AttachmentDownloadResolver = getAttachmentDownload,
  downloadScope = "attachment",
): Promise<SignedDownload> {
  const requestKey = `${downloadScope}:${attachmentId}:${displayAttempt}`;
  const existing = inFlightSignedDownloads.get(requestKey);
  if (existing?.token === token) return existing.promise;

  const promise = downloadResolver(token, attachmentId);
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
      downloadResolver?: AttachmentDownloadResolver;
      downloadScope?: string;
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
      this.input.downloadResolver,
      this.input.downloadScope,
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
  downloadResolver,
  downloadScope,
  token,
}: {
  attachment: AttachmentDto;
  downloadResolver?: AttachmentDownloadResolver;
  downloadScope?: string;
  token: string;
}): React.JSX.Element {
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState(false);
  const imageController = useMemo(
    () =>
      new SignedAttachmentImageController({
        attachmentId: attachment.id,
        downloadResolver,
        downloadScope,
        setError,
        setUrl,
        token,
      }),
    [attachment.id, downloadResolver, downloadScope, token],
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
  downloadResolver,
  downloadScope,
  token,
}: {
  attachment: AttachmentDto;
  downloadResolver?: AttachmentDownloadResolver;
  downloadScope?: string;
  token: string;
}): React.JSX.Element {
  return (
    <li className={`attachment-item attachment-status-${attachment.status.toLowerCase()}`}>
      {attachmentNeedsDownload(attachment) ? (
        <SignedAttachmentImage
          attachment={attachment}
          downloadResolver={downloadResolver}
          downloadScope={downloadScope}
          token={token}
        />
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
  ariaLabel,
  attachments,
  downloadResolver,
  downloadScope,
  groupByRole = false,
  groupByTaskCategory = false,
  token,
}: {
  ariaLabel?: string;
  attachments: readonly AttachmentDto[];
  downloadResolver?: AttachmentDownloadResolver;
  downloadScope?: string;
  groupByRole?: boolean;
  groupByTaskCategory?: boolean;
  token: string;
}): React.JSX.Element {
  if (attachments.length === 0) {
    return <p className="attachment-empty">Nu există fotografii.</p>;
  }

  const groups = groupByTaskCategory
    ? groupTaskAttachmentsByCategory(attachments).map((group) => ({
        attachments: group.attachments,
        key: group.category,
        label: taskAttachmentCategoryLabels[group.category],
      }))
    : groupByRole
      ? groupAttachmentsByRole(attachments).map((group) => ({
          attachments: group.attachments,
          key: group.role,
          label: attachmentRoleLabels[group.role],
        }))
      : [
          {
            attachments,
            key: attachments[0]?.role ?? "REPORT",
            label: ariaLabel ?? attachmentRoleLabels[attachments[0]?.role ?? "REPORT"],
          },
        ];

  return (
    <div aria-live="polite" className="attachment-gallery">
      {groups.map((group) => (
        <section className="attachment-role-group" key={group.key}>
          {groupByRole || groupByTaskCategory ? <h4>{group.label}</h4> : null}
          <ul aria-label={group.label} className="attachment-list">
            {group.attachments.map((attachment) => (
              <AttachmentItem
                attachment={attachment}
                downloadResolver={downloadResolver}
                downloadScope={downloadScope}
                key={attachment.id}
                token={token}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
