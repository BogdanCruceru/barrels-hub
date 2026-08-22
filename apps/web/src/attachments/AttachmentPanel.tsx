import type { AttachmentDto } from "@barrels/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { listRequestAttachments, listTaskAttachments } from "../api";
import { AttachmentGallery } from "./AttachmentGallery";
import {
  isAttachmentsUnavailable,
  setAttachmentFeatureAvailability,
  useAttachmentFeatureAvailability,
} from "./attachment-feature-state";
import {
  ATTACHMENT_MAX_POLLING_MS,
  ATTACHMENT_POLL_INTERVAL_MS,
  hasPendingAttachments,
  shouldPollAttachments,
} from "./attachment-ui-policy";

interface AttachmentPanelProps {
  groupByRole?: boolean;
  targetId: string;
  targetType: "request" | "task";
  token: string;
}

export function AttachmentPanel({
  groupByRole = false,
  targetId,
  targetType,
  token,
}: AttachmentPanelProps): React.JSX.Element | null {
  const availability = useAttachmentFeatureAvailability();
  const [attachments, setAttachments] = useState<AttachmentDto[]>([]);
  const [error, setError] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine !== false,
  );
  const [pollingExpired, setPollingExpired] = useState(false);
  const [visible, setVisible] = useState(() =>
    typeof document === "undefined" ? true : document.visibilityState !== "hidden",
  );
  const loadingRef = useRef(false);
  const pollingStartedAt = useRef<number | undefined>(undefined);

  const load = useCallback(async (): Promise<void> => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    setError(false);
    try {
      const next =
        targetType === "request"
          ? await listRequestAttachments(token, targetId)
          : await listTaskAttachments(token, targetId);
      setAttachments(next);
      setAttachmentFeatureAvailability("enabled");
    } catch (caught) {
      if (isAttachmentsUnavailable(caught)) {
        setAttachmentFeatureAvailability("disabled");
      } else {
        setError(true);
      }
    } finally {
      loadingRef.current = false;
      setLoaded(true);
      setLoading(false);
    }
  }, [targetId, targetType, token]);

  useEffect(() => {
    setAttachments([]);
    setError(false);
    setExpanded(false);
    setLoaded(false);
    setPollingExpired(false);
    pollingStartedAt.current = undefined;
  }, [targetId, targetType]);

  useEffect(() => {
    if (expanded && !loaded && availability !== "disabled") void load();
  }, [availability, expanded, load, loaded]);

  const pending = hasPendingAttachments(attachments);

  useEffect(() => {
    if (!pending) {
      pollingStartedAt.current = undefined;
      setPollingExpired(false);
      return;
    }
    pollingStartedAt.current ??= Date.now();
  }, [pending]);

  useEffect(() => {
    const updateVisibility = (): void => {
      const nextVisible = document.visibilityState !== "hidden";
      setVisible(nextVisible);
      if (nextVisible && navigator.onLine !== false && pending) void load();
    };
    const updateOnline = (): void => {
      const nextOnline = navigator.onLine !== false;
      setOnline(nextOnline);
      if (nextOnline && document.visibilityState !== "hidden" && pending) void load();
    };
    document.addEventListener("visibilitychange", updateVisibility);
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    return () => {
      document.removeEventListener("visibilitychange", updateVisibility);
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
    };
  }, [load, pending]);

  useEffect(() => {
    if (
      !shouldPollAttachments({
        attachments,
        availability,
        expanded,
        online,
        pollingExpired,
        visible,
      })
    ) {
      return;
    }

    const intervalId = window.setInterval(() => {
      const startedAt = pollingStartedAt.current ?? Date.now();
      pollingStartedAt.current = startedAt;
      if (Date.now() - startedAt >= ATTACHMENT_MAX_POLLING_MS) {
        setPollingExpired(true);
        window.clearInterval(intervalId);
        return;
      }
      void load();
    }, ATTACHMENT_POLL_INTERVAL_MS);
    return () => window.clearInterval(intervalId);
  }, [attachments, availability, expanded, load, online, pollingExpired, visible]);

  if (availability === "disabled") return null;

  return (
    <section className="attachment-panel">
      <button
        aria-expanded={expanded}
        className="secondary compact attachment-toggle"
        onClick={() => setExpanded((current) => !current)}
        type="button"
      >
        Fotografii{loaded ? ` (${attachments.length})` : ""}
      </button>
      {expanded ? (
        <div className="attachment-panel-content">
          {loading && !loaded ? <p aria-live="polite">Se încarcă fotografiile…</p> : null}
          {error ? (
            <div className="attachment-load-error" role="alert">
              <p>Fotografiile nu au putut fi încărcate.</p>
              <button className="secondary compact" onClick={() => void load()} type="button">
                Încearcă din nou
              </button>
            </div>
          ) : null}
          {loaded ? (
            <AttachmentGallery
              attachments={attachments}
              groupByRole={groupByRole}
              token={token}
            />
          ) : null}
          {pollingExpired ? (
            <div className="attachment-polling-stopped" role="status">
              <span>Actualizarea automată s-a oprit.</span>
              <button className="secondary compact" onClick={() => void load()} type="button">
                Actualizează
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
