import { Button } from "antd";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { TaskJustificationNotificationDto } from "@barrels/contracts";
import { listJustificationNotifications, markJustificationNotificationRead } from "./api";
import { watchTaskAccess } from "./task-access-refresh";

const messages: Record<TaskJustificationNotificationDto["type"], string> = {
  JUSTIFICATION_REQUESTED: "Ți s-a solicitat justificarea nepreluării acestui task.",
  JUSTIFICATION_RESPONDED: "Executantul a răspuns solicitării tale de justificare.",
  JUSTIFICATION_ANALYZED: "Justificarea a fost analizată. Acest lucru nu reprezintă acceptare sau respingere.",
  JUSTIFICATION_CLARIFICATION_REQUESTED: "Ți s-au solicitat clarificări suplimentare.",
  JUSTIFICATION_CLARIFICATION_RESPONDED: "Executantul a răspuns clarificării solicitate de tine.",
};

export function JustificationInbox({ token, onCount }: { token: string; onCount?: (count: number | null) => void }): React.JSX.Element | null {
  const [items, setItems] = useState<TaskJustificationNotificationDto[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const opening = useRef(false);
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    setItems([]); setError(""); onCount?.(null);
    const load = async () => {
      const version = ++generation.current;
      try {
        const result = await listJustificationNotifications(token);
        if (active && version === generation.current) { setItems(result); setError(""); onCount?.(result.length); }
      } catch {
        if (active && version === generation.current) { setItems([]); onCount?.(0); setError("Notificările de justificare nu pot fi încărcate."); }
      }
    };
    void load();
    const stop = watchTaskAccess(() => { if (!opening.current) void load(); });
    return () => { active = false; ++generation.current; stop(); };
  }, [token, onCount]);

  async function open(item: TaskJustificationNotificationDto) {
    if (opening.current) return;
    opening.current = true; setBusy(true);
    const version = ++generation.current;
    try {
      // Reauthorize even a previously read notification before navigating.
      const result = await markJustificationNotificationRead(token, item.id);
      if (version !== generation.current) return;
      setItems(current => current.map(row => row.id === result.id ? result : row));
      navigate(`/tasks?taskId=${encodeURIComponent(result.taskId)}`);
    } catch {
      if (version === generation.current) { setItems([]); onCount?.(0); setError("Notificarea nu mai este disponibilă. Accesul va fi reverificat."); }
    } finally { opening.current = false; setBusy(false); }
  }

  if (!items.length && !error) return null;
  return <section aria-label="Notificări de justificare">
    <h2>Justificări</h2>
    {error ? <p role="alert">{error}</p> : null}
    <div className="inbox-list">
      {items.map(item => <article className={`request-card inbox-item ${item.read ? "read" : "attention"}`} key={item.id}>
        <p>{item.read ? "Citită" : "Necitită"} · {new Date(item.createdAt).toLocaleString("ro-RO")}</p>
        <h3 style={{ overflowWrap: "anywhere" }}>{item.taskCode} · {item.title}</h3>
        <p>{item.currentAssignment ? "Atribuirea curentă" : "Atribuire anterioară"}</p>
        <p>{messages[item.type]}</p>
        {item.reason ? <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{item.reason}</p> : null}
        {item.type === "JUSTIFICATION_REQUESTED" && item.state === "COMPLETED" ? <p>Justificare transmisă</p> : null}
        <Button disabled={busy} onClick={() => void open(item)}>Deschide taskul</Button>
      </article>)}
    </div>
  </section>;
}
