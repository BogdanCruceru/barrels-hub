import type { AttachmentDto } from "@barrels/contracts";
import { useEffect, useRef, useState } from "react";
import { getAttachmentDownload } from "../api";
import {
  attachmentRoleLabels,
  attachmentStatusLabels,
  attachmentNeedsDownload,
  canRefreshSignedDownload,
  groupAttachmentsByRole,
} from "./attachment-ui-policy";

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
  const [requestVersion, setRequestVersion] = useState(0);
  const refreshCount = useRef(0);

  useEffect(() => {
    let active = true;
    setError(false);
    void getAttachmentDownload(token, attachment.id).then(
      (download) => {
        if (active) setUrl(download.url);
      },
      () => {
        if (active) setError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [attachment.id, requestVersion, token]);

  useEffect(() => {
    refreshCount.current = 0;
    setUrl(undefined);
  }, [attachment.id]);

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
      onError={() => {
        if (!canRefreshSignedDownload(refreshCount.current)) {
          setError(true);
          return;
        }
        refreshCount.current += 1;
        setUrl(undefined);
        setRequestVersion((current) => current + 1);
      }}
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
