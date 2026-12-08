import { useEffect, useRef, useState } from "react";
import type { SignedDownloadResponseDto } from "@barrels/contracts";

type Action = "open" | "download" | "share";

export function PdfDocument({ bytes, filename, id, token, downloadResolver }: {
  bytes: number;
  filename: string;
  id: string;
  token: string;
  downloadResolver(token: string, id: string): Promise<SignedDownloadResponseDto>;
}): React.JSX.Element {
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sharing, setSharing] = useState<File>();
  const canShareFile = typeof navigator.canShare === "function" && typeof navigator.share === "function" &&
    navigator.canShare({ files: [new File([], filename, { type: "application/pdf" })] });
  useEffect(() => {
    setBusy(false);
    setSharing(undefined);
    setError("");
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [id, token]);

  useEffect(() => {
    if (!sharing) return;
    const expiry = window.setTimeout(() => setSharing(undefined), 60_000);
    return () => window.clearTimeout(expiry);
  }, [sharing]);

  async function retrieve(action: Action) {
    if (request.current) return;
    const viewer = action === "open" ? window.open("about:blank", "_blank") : null;
    if (action === "open" && !viewer) {
      setError("Browserul a blocat deschiderea. Poți descărca documentul.");
      return;
    }
    if (viewer) viewer.opener = null;
    const run = new AbortController();
    request.current = run;
    setError("");
    setSharing(undefined);
    setBusy(true);
    try {
      const { url } = await downloadResolver(token, id);
      if (run.signal.aborted) { viewer?.close(); return; }
      const response = await fetch(url, {
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: run.signal,
      });
      if (!response.ok) throw new Error();
      const blob = await response.blob();
      if (run.signal.aborted) { viewer?.close(); return; }
      if (blob.size !== bytes) throw new Error();
      if (action === "share") {
        const file = new File([blob], filename, { type: "application/pdf" });
        if (!navigator.canShare({ files: [file] })) throw new Error();
        if (navigator.userActivation?.isActive) await navigator.share({ files: [file] });
        else setSharing(file);
        return;
      }

      const handle = URL.createObjectURL(new Blob([blob], { type: viewer ? "application/pdf" : "application/octet-stream" }));
      window.setTimeout(() => URL.revokeObjectURL(handle), 60_000);
      if (viewer) {
        viewer.location.replace(handle);
      } else {
        const link = document.createElement("a");
        link.href = handle;
        link.download = filename;
        link.rel = "noopener";
        document.body.append(link);
        link.click();
        link.remove();
      }
    } catch (failure) {
      viewer?.close();
      if (!run.signal.aborted && !(failure instanceof DOMException && failure.name === "AbortError")) {
        setError("Documentul nu a putut fi preluat. Reîncearcă.");
      }
    } finally {
      if (request.current === run) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <div className="attachment-document">
      <div className="communication-document">
        <b aria-hidden="true">PDF</b>
        <span>{filename}</span>
        <small>{new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 1 }).format(bytes / 1024)} KiB</small>
      </div>
      <div className="action-row">
        <button type="button" className="secondary compact" disabled={busy}
          aria-label={"Deschide " + filename} onClick={() => void retrieve("open")}>Deschide</button>
        <button type="button" className="secondary compact" disabled={busy}
          aria-label={"Descarcă " + filename} onClick={() => void retrieve("download")}>Descarcă</button>
        {canShareFile && (
          <button type="button" className="secondary compact" disabled={busy}
            aria-label={"Partajează " + filename} onClick={() => void retrieve("share")}>Partajează</button>
        )}
      </div>
      {sharing && (
        <button type="button" className="secondary compact" onClick={() => {
          void navigator.share({ files: [sharing] }).catch((failure: Error) => {
            if (failure.name !== "AbortError") setError("Partajarea a eșuat.");
          }).finally(() => setSharing(undefined));
        }}>Deschide meniul de partajare</button>
      )}
      {busy && <small role="status">Se preia documentul…</small>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
