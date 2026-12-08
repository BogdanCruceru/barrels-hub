import type { AttachmentDto, SignedDownloadResponseDto } from "@barrels/contracts";
import { conversationThumbnail } from "./conversation-thumbnail";
import { PdfDocument } from "./PdfDocument";
import { Image } from "antd";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { getAttachmentDownload, supportsConversationPhotos } from "../api";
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
  private displayedUrl?: string;
  private expiresAt = 0;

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
    this.displayedUrl = undefined;
    this.generation += 1;
  }

  refreshIfExpired(url: string): boolean {
    if (url !== this.displayedUrl || Date.now() < this.expiresAt) return false;
    this.imageError(url);
    return true;
  }

  imageError(url = this.displayedUrl): void {
    // Both the thumbnail and the open preview can report the same failed load.
    if (!this.mounted || !url || url !== this.displayedUrl) return;
    this.displayedUrl = undefined;
    this.input.setUrl(undefined);
    if (!canRefreshSignedDownload(this.refreshCount)) {
      this.input.setError(true);
      return;
    }
    this.refreshCount += 1;
    this.displayAttempt += 1;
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
        if (this.mounted && this.generation === generation) {
          this.displayedUrl = download.url;
          this.expiresAt = Date.now() + download.expiresInSeconds * 1000;
          this.input.setUrl(download.url);
        }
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

interface PreviewPhoto {
  id: string;
  url?: string;
  error: boolean;
  controller: SignedAttachmentImageController;
}

interface PhotoActions {
  thumbnailResolver?:AttachmentDownloadResolver;
  active: boolean;
  onOpen(id: string, trigger: HTMLButtonElement): void;
  onPreviewPhoto(photo: PreviewPhoto): void;
}

function photoLabel(attachment: AttachmentDto): string {
  return attachment.caption ? `Fotografie: ${attachment.caption}` : attachmentRoleLabels[attachment.role];
}

function SignedAttachmentImage({
  thumbnailResolver,
  active,
  attachment,
  downloadResolver,
  downloadScope,
  onOpen,
  onPreviewPhoto,
  token,
}: PhotoActions & {
  attachment: AttachmentDto;
  downloadResolver?: AttachmentDownloadResolver;
  downloadScope?: string;
  token: string;
}): React.JSX.Element {
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState(false);
  const separateThumbnail = attachment.role === "CONVERSATION";
  const deferHistoricalImage = !separateThumbnail && supportsConversationPhotos();
  const fullOnOpen = separateThumbnail || deferHistoricalImage;
  const [fullUrl,setFullUrl] = useState<string>();
  const [fullError,setFullError] = useState(false);
  const thumbnail = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(typeof IntersectionObserver === "undefined");
  const imageController = useMemo(
    () =>
      new SignedAttachmentImageController({
        attachmentId: attachment.id,
        downloadResolver:separateThumbnail ? thumbnailResolver ?? conversationThumbnail : downloadResolver,
        downloadScope:separateThumbnail ? (downloadScope ?? "conversation")+"-thumbnail" : downloadScope,
        setError,
        setUrl,
        token,
      }),
    [attachment.id, downloadResolver, downloadScope, token,separateThumbnail,thumbnailResolver],
  );

  useEffect(() => {
    if (inView || deferHistoricalImage) return;
    if (active) { setInView(true); return; }
    if (!thumbnail.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setInView(true);
        observer.disconnect();
      }
    });
    observer.observe(thumbnail.current);
    return () => observer.disconnect();
  }, [active, inView, deferHistoricalImage]);

  const fullController=useMemo(()=>new SignedAttachmentImageController({attachmentId:attachment.id,token,
    downloadResolver,downloadScope:separateThumbnail ? (downloadScope ?? "conversation")+"-full" : downloadScope,setUrl:setFullUrl,setError:setFullError}),[attachment.id,token,downloadResolver,downloadScope,separateThumbnail]);
  useEffect(()=>{
    if (!active || !fullOnOpen) return;
    setFullUrl(undefined); setFullError(false); fullController.mount();
    return ()=>fullController.unmount();
  },[active,fullOnOpen,fullController]);
  const needed = !deferHistoricalImage && (inView || active);
  useEffect(() => {
    if (!needed) return;
    imageController.mount();
    return () => {
      imageController.unmount();
    };
  }, [imageController, needed]);

  useLayoutEffect(() => {
    const controller=fullOnOpen ? fullController : imageController;
    const currentUrl=fullOnOpen ? fullUrl : url;
    if (!active || (currentUrl && controller.refreshIfExpired(currentUrl))) return;
    onPreviewPhoto({id:attachment.id,url:currentUrl,error:fullOnOpen ? fullError : error,controller});
  }, [active, attachment.id, url, error, imageController, onPreviewPhoto,fullOnOpen,fullController,fullError,fullUrl]);

  const alt = photoLabel(attachment);
  if (deferHistoricalImage || (separateThumbnail && error)) {
    return <button type="button" className="attachment-photo-trigger attachment-photo-placeholder" aria-label={`Mărește fotografia · ${alt}`}
      onClick={event => onOpen(attachment.id, event.currentTarget)}>Deschide imaginea</button>;
  }
  if (error) {
    return <p className="attachment-image-error">Imaginea nu poate fi afișată momentan.</p>;
  }
  if (!url) {
    return (
      <div ref={thumbnail}
        aria-label="Se încarcă fotografia"
        className="attachment-thumbnail-loading"
        role="img"
      />
    );
  }

  return (
    <button type="button" className="attachment-photo-trigger" aria-label={`Mărește fotografia · ${alt}`}
      onClick={event => onOpen(attachment.id, event.currentTarget)}>
      <SignedAttachmentImageView alt={alt} height={attachment.height} onError={() => imageController.imageError(url)} url={url} width={attachment.width} />
    </button>
  );
}

function AttachmentItem({
  attachment,
  downloadResolver,
  downloadScope,
  token,
  ...photoActions
}: PhotoActions & {
  attachment: AttachmentDto;
  downloadResolver?: AttachmentDownloadResolver;
  downloadScope?: string;
  token: string;
}): React.JSX.Element {
  return (
    <li className={`attachment-item attachment-status-${attachment.status.toLowerCase()}`} tabIndex={-1}>
      {attachment.pdfFilename && attachmentNeedsDownload(attachment) ? (
        <PdfDocument
          bytes={attachment.normalizedSizeBytes ?? attachment.declaredSizeBytes}
          filename={attachment.pdfFilename}
          id={attachment.id}
          token={token}
          downloadResolver={downloadResolver ?? getAttachmentDownload}
        />
      ) : attachmentNeedsDownload(attachment) ? (
        <SignedAttachmentImage
          {...photoActions}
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
        <small>{attachment.purpose === "BLOCKAGE_EVIDENCE" ? "Blocaj" : attachmentRoleLabels[attachment.role]} · {new Date(attachment.createdAt).toLocaleDateString("ro-RO")}{attachment.uploaderName ? " · " + attachment.uploaderName : ""}</small>
        {attachment.pdfFilename && !attachmentNeedsDownload(attachment) ? <span>{attachment.pdfFilename}</span> : null}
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

interface AttachmentGalleryProps {
  thumbnailResolver?:AttachmentDownloadResolver;
  ariaLabel?: string;
  attachments: readonly AttachmentDto[];
  downloadResolver?: AttachmentDownloadResolver;
  downloadScope?: string;
  groupByRole?: boolean;
  groupByTaskCategory?: boolean;
  token: string;
}

export function AttachmentGallery(props: AttachmentGalleryProps): React.JSX.Element {
  const first = props.attachments[0];
  if (!first) {
    return <p className="attachment-empty">Nu există fotografii.</p>;
  }
  return <Gallery key={`${props.token}:${props.downloadScope ?? "attachment"}:${first.taskId ?? first.workRequestId ?? ""}`} {...props} />;
}

function Gallery({
  ariaLabel, attachments, downloadResolver, thumbnailResolver, downloadScope, groupByRole, groupByTaskCategory, token,
}: AttachmentGalleryProps): React.JSX.Element {
  const [selectedId, select] = useState<string>();
  const [previewPhoto, setPreviewPhoto] = useState<PreviewPhoto>();
  const openerItem = useRef<HTMLLIElement | null>(null);
  const historyKey = useId();
  const swipe = useRef<{ x: number; y: number } | null>(null);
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

  const photos = groups.flatMap(group => group.attachments.filter(attachment => !attachment.pdfFilename && attachmentNeedsDownload(attachment)));
  const current = photos.findIndex(photo => photo.id === selectedId);
  const open = current >= 0;
  const active = open && previewPhoto?.id === selectedId ? previewPhoto : undefined;
  useEffect(() => {
    if (selectedId && !open) select(undefined);
  }, [open, selectedId]);

  // One URL-free history entry lets Android Back dismiss this layer before its parent.
  useEffect(() => {
    if (!open) return;
    const url = window.location.href;
    window.history.pushState({ ...window.history.state, attachmentPreview: historyKey }, "");
    const onBack = () => {
      if (window.history.state?.attachmentPreview !== historyKey) select(undefined);
    };
    window.addEventListener("popstate", onBack);
    return () => {
      window.removeEventListener("popstate", onBack);
      if (window.location.href === url && window.history.state?.attachmentPreview === historyKey) window.history.back();
    };
  }, [historyKey, open]);

  function openPhoto(id: string, button: HTMLButtonElement): void {
    openerItem.current = button.closest("li");
    setPreviewPhoto(undefined);
    select(id);
  }

  return (
    <div aria-live="polite" className="attachment-gallery">
      {groups.map((group) => (
        <section className="attachment-role-group" key={group.key}>
          {groupByRole || groupByTaskCategory ? <h4>{group.label}</h4> : null}
          <ul aria-label={group.label} className="attachment-list">
            {group.attachments.map((attachment) => (
              <AttachmentItem
                active={attachment.id === selectedId}
                onOpen={openPhoto}
                onPreviewPhoto={setPreviewPhoto}
                attachment={attachment}
                thumbnailResolver={thumbnailResolver}
                downloadResolver={downloadResolver}
                downloadScope={downloadScope}
                key={attachment.id}
                token={token}
              />
            ))}
          </ul>
        </section>
      ))}
      {open || previewPhoto ? <Image.PreviewGroup
        classNames={{ popup: { root: "attachment-photo-viewer" } }}
        icons={{
          prev: <span role="img" aria-label="Fotografia anterioară">‹</span>,
          next: <span role="img" aria-label="Fotografia următoare">›</span>,
        }}
        items={photos.map(photo => ({
          src: photo.id === selectedId ? active?.url : undefined,
          alt: photoLabel(photo),
          referrerPolicy: "no-referrer",
        }))}
        preview={{
          open, current: Math.max(0, current), zIndex: 1200,
          alt: photos[current] ? photoLabel(photos[current]) : "Fotografie",
          onChange: index => select(photos[index]?.id),
          onOpenChange: visible => { if (!visible) select(undefined); },
          afterOpenChange: visible => {
            if (!visible) {
              setPreviewPhoto(undefined);
              // A renewed URL can replace the button. A denied renewal leaves only its status.
              const item = openerItem.current;
              (item?.querySelector("button") ?? item)?.focus({ preventScroll: true });
            }
          },
          countRender: (index, total) => `${index} / ${total}`,
          closeIcon: <span role="img" aria-label="Închide fotografia">×</span>,
          actionsRender: (_, { actions, transform }) => (
            <div className="attachment-preview-zoom">
              <button type="button" aria-label="Micșorează" disabled={!active?.url || transform.scale <= 1} onClick={actions.onZoomOut}>−</button>
              <button type="button" aria-label="Revino la dimensiunea inițială" disabled={!active?.url} onClick={actions.onReset}>{Math.round(transform.scale * 100)}%</button>
              <button type="button" aria-label="Mărește" disabled={!active?.url || transform.scale >= 50} onClick={actions.onZoomIn}>+</button>
            </div>
          ),
          imageRender: (image, { transform }) => active?.url ? (
            <span key={active.id} className="attachment-preview-image"
              onErrorCapture={() => active.controller.imageError(active.url)}
              onTouchStartCapture={event => {
                const touch = event.touches[0];
                swipe.current = touch && event.touches.length === 1 && transform.scale === 1 ? { x: touch.clientX, y: touch.clientY } : null;
              }}
              onTouchCancel={() => { swipe.current = null; }}
              onTouchEndCapture={event => {
                const start = swipe.current;
                const end = event.changedTouches[0];
                swipe.current = null;
                if (!start || !end || event.touches.length || transform.scale !== 1) return;
                const dx = end.clientX - start.x;
                const dy = end.clientY - start.y;
                if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
                  const next = photos[current + (dx < 0 ? 1 : -1)];
                  if (next) select(next.id);
                }
              }}>{image}</span>
          ) : <span role="status" className="attachment-preview-status">{active?.error ? "Imaginea nu poate fi afișată momentan." : "Se încarcă fotografia…"}</span>,
        }}
      /> : null}
    </div>
  );
}
