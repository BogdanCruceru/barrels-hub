import { useRef, useState, useSyncExternalStore } from "react";
import { Modal } from "antd";
import type { CommunicationReadCutoff } from "@barrels/contracts";
import { canWriteCommunications, communicationApi, subscribeReleaseCompatibility } from "../api";
import { useShellCounters } from "../attention-overview";
import { pwaOperations } from "../pwa-update-safety";

export function CommunicationReadControls({ token }: { token: string }) {
  const counters = useShellCounters();
  const writes = useSyncExternalStore(subscribeReleaseCompatibility, canWriteCommunications);
  const [selection, setSelection] = useState<CommunicationReadCutoff[] | null>(null);
  const [busy, setBusy] = useState(false), [feedback, setFeedback] = useState("");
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
    setFeedback("");
    try {
      const rows = await communicationApi<CommunicationReadCutoff[]>(token, "/read-selection");
      if (rows.length) setSelection(rows);
      else {
        setFeedback("Toate conversațiile sunt la zi.");
        window.dispatchEvent(new Event("barrels:communications-changed"));
      }
    } catch {
      setFeedback("Conversațiile necitite nu au putut fi verificate. Reîncearcă.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  async function confirm() {
    if (!writes || !selection || running.current) return;
    running.current = true;
    setBusy(true);
    setFeedback("");
    const receipt = "communication-bulk-read:" + crypto.randomUUID();
    try {
      for (let start = 0; start < selection.length; start += 500) {
        await communicationApi(token, "/read-selection", { threads: selection.slice(start, start + 500) }, receipt);
      }
      setSelection(null);
      setFeedback("Marcarea conversațiilor accesibile a fost salvată.");
    } catch {
      setFeedback("Marcarea nu a fost confirmată. Poți reîncerca aceeași selecție.");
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
      onOk={() => void confirm()} onCancel={() => { if (!busy) { setSelection(null); setFeedback(""); } }}>
      <p>Se marchează mesajele din toate conversațiile selectate, inclusiv cele arhivate și cele cu notificările oprite. Mesajele sosite după selectare rămân necitite.</p>
      {feedback && <p role="status">{feedback}</p>}
    </Modal>
  </div>;
}
