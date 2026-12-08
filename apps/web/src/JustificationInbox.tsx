import type { TaskJustificationNotificationDto } from "@barrels/contracts";
import { Button } from "antd";
import { InformationReadButton } from "./attention-overview";

const messages: Record<TaskJustificationNotificationDto["type"], string> = {
  JUSTIFICATION_REQUESTED: "Ți s-a solicitat justificarea nepreluării acestui task.",
  JUSTIFICATION_RESPONDED: "Executantul a răspuns solicitării tale de justificare.",
  JUSTIFICATION_ANALYZED: "Justificarea a fost analizată. Acest lucru nu reprezintă acceptare sau respingere.",
  JUSTIFICATION_CLARIFICATION_REQUESTED: "Ți s-au solicitat clarificări suplimentare.",
  JUSTIFICATION_CLARIFICATION_RESPONDED: "Executantul a răspuns clarificării solicitate de tine.",
};

export function JustificationNotice({
  item, token, actionable, showRead, busy, opening = false, onOpen,
}: {
  item: TaskJustificationNotificationDto;
  token: string;
  actionable: boolean;
  showRead: boolean;
  busy: boolean;
  opening?: boolean;
  onOpen(): void;
}): React.JSX.Element {
  return (
    <article className={`request-card inbox-item ${actionable ? "attention" : item.read ? "read" : "unread"}`}>
      <p>{item.read ? "Citită" : "Necitită"} · {new Date(item.createdAt).toLocaleString("ro-RO")}</p>
      <h3>{item.taskCode} · {item.title}</h3>
      <p>{item.currentAssignment ? "Atribuirea curentă" : "Atribuire anterioară"}</p>
      <p>{messages[item.type]}</p>
      {item.reason ? <p style={{ whiteSpace: "pre-wrap" }}>{item.reason}</p> : null}
      {item.type === "JUSTIFICATION_REQUESTED" && item.state === "COMPLETED" ? <p>Justificare transmisă</p> : null}
      {showRead ? <InformationReadButton token={token} item={{ kind: "justification", id: item.id }} /> : null}
      <Button aria-busy={opening} disabled={busy} onClick={onOpen}>Deschide taskul</Button>
      {opening ? <span className="muted" role="status">Se deschide notificarea…</span> : null}
    </article>
  );
}
