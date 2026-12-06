import { useRef, useState, useSyncExternalStore } from "react";
import { Modal } from "antd";
import type { CommunicationReadCutoff } from "@barrels/contracts";
import { canWriteCommunications, communicationApi, subscribeReleaseCompatibility } from "../api";
import { useShellCounters } from "../attention-overview";
import { pwaOperations } from "../pwa-update-safety";
import { useReadFeedback } from "../read-feedback";

export function CommunicationReadControls({ token, dismissSuccess = false }: { token: string; dismissSuccess?: boolean }) {
  const counters = useShellCounters();
  const writes = useSyncExternalStore(subscribeReleaseCompatibility, canWriteCommunications);
  const [selection, setSelection] = useState<CommunicationReadCutoff[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useReadFeedback(dismissSuccess);
  const running = useRef(false);
  const canPrepare = writes && counters?.communicationHiddenUnread !== undefined &&
    (counters.communicationHiddenUnread ||
      (counters.communicationUnread !== undefined && counters.communicationUnread > 0));
  const showButton = busy || canPrepare;
  if (!showButton && selection === null && !feedback) return null;

  async function prepare() {
    if (!canPrepare || running.current) return;
    running.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const rows = await communicationApi<CommunicationReadCutoff[]>(token, "/read-selection");
      if (rows.length) setSelection(rows);
      else {
        setFeedback({ text: "Toate conversațiile sunt la zi.", confirmed: true });
        window.dispatchEvent(new Event("barrels:communications-changed"));
      }
    } catch {
      setFeedback({ text: "Conversațiile necitite nu au putut fi verificate. Reîncearcă.", confirmed: false });
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  async function confirm() {
    if (!writes || !selection || running.current) return;
    running.current = true;
    setBusy(true);
    setFeedback(null);
    const receipt = "communication-bulk-read:" + crypto.randomUUID();
    try {
      for (let start = 0; start < selection.length; start += 500) {
        await communicationApi(token, "/read-selection", { threads: selection.slice(start, start + 500) }, receipt);
      }
      setSelection(null);
      setFeedback({ text: "Marcarea conversațiilor accesibile a fost salvată.", confirmed: true });
    } catch {
      setFeedback({ text: "Marcarea nu a fost confirmată. Poți reîncerca aceeași selecție.", confirmed: false });
    } finally {
      // Repeating the frozen sequence bounds is safe after an interrupted response.
      pwaOperations.confirm(receipt);
      running.current = false;
      setBusy(false);
      window.dispatchEvent(new Event("barrels:communications-changed"));
      try { localStorage.setItem("barrels:communications-read-change", crypto.randomUUID()); } catch { /* Optional cross-window refresh. */ }
    }
  }
  return <div className="communication-read-control">
    {showButton && <button type="button" className="secondary compact" disabled={busy}
      onClick={() => void prepare()}>Marchează toate ca citite</button>}
    {!selection && feedback && <p role="status">{feedback}</p>}
    <Modal open={selection !== null} title="Marchează toate ca citite?"
      okText="Confirmă" cancelText="Renunță" confirmLoading={busy} okButtonProps={{ disabled: !writes }}
      onOk={() => void confirm()} onCancel={() => { if (!busy) { setSelection(null); setFeedback(null); } }}>
      <p>Se marchează mesajele din toate conversațiile selectate, inclusiv cele arhivate și cele cu notificările oprite. Mesajele sosite după selectare rămân necitite.</p>
      {feedback && <p role="status">{feedback}</p>}
    </Modal>
  </div>;
}
