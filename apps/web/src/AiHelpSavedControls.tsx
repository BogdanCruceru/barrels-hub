import { aiHelpSavedLabels, aiHelpSavedLimits, type AiHelpSavedOpen, type AiHelpSavedSummary } from "@barrels/contracts";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { ChatIcon } from "./communications/ChatIcon";
import { ApiError, deleteAiHelpSaved, listAiHelpSaved, openAiHelpSaved, putAiHelpSaved } from "./api";

type Pane = { kind: "list" | "save" } | { kind: "rename" | "delete"; item: AiHelpSavedSummary } | null;
type Props = {
  token: string; toolbar: HTMLDivElement; busy: boolean; item: AiHelpSavedSummary | null;
  turns: readonly { id: string; capsule?: string; label: string; temporary?: boolean }[]; omitted: number; withheld: number;
  identify(): string; canReplaceConversation(): boolean; onNew(): void; onOpen(result: AiHelpSavedOpen): void;
  onSaved(item: AiHelpSavedSummary, turnIds?: string[]): void;
  onDeleted(id: string): void; onPending(pending: boolean): void; onManaging(managing: boolean): void; onSessionLost(): void;
};

const date = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", dateStyle: "medium", timeStyle: "short" });
const exchanges = (count: number) => count + (count === 1 ? " schimb" : " schimburi");

export function AiHelpSavedControls({ token, toolbar, busy, item, turns, omitted, withheld, identify,
  canReplaceConversation, onNew, onOpen, onSaved, onDeleted, onPending, onManaging, onSessionLost }: Props) {
  const controlsId = useId();
  const [pane, setPane] = useState<Pane>(null);
  const [items, setItems] = useState<AiHelpSavedSummary[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [label, setLabel] = useState<string>(aiHelpSavedLabels[0]);
  const [number, setNumber] = useState("");
  const [message, setMessage] = useState("");
  const [waiting, setWaiting] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const eligible = turns.flatMap((turn, index) => turn.capsule ? [{ id: turn.id, position: index + 1, label: turn.label, capsule: turn.capsule }] : []);
  const selectedTurns = eligible.filter(turn => selected.includes(turn.id));
  const selectedCapsules = selectedTurns.map(turn => turn.capsule);
  const tooLarge = selectedCapsules.reduce((size, value) => size + value.length, 0) > aiHelpSavedLimits.request;
  const disabled = busy || waiting;
  const paneKind = pane?.kind;
  const showingSavedList = pane !== null && pane.kind !== "save";
  const saveLabel = item ? "Actualizează salvarea existentă" : "Salvează conversația";
  const paneContent = useRef<HTMLDivElement | HTMLFormElement>(null);

  useEffect(() => {
    onManaging(!!paneKind);
    if (paneKind) paneContent.current?.focus({ preventScroll: true });
    return () => onManaging(false);
  }, [paneKind, onManaging]);

  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
    onPending(false);
  }, [token, onPending]);

  async function run<T>(operation: (signal: AbortSignal) => Promise<T>, finish: (value: T) => void) {
    if (busy || pending.current) return;
    const request = new AbortController();
    pending.current = request;
    setWaiting(true);
    onPending(true);
    setMessage("");
    const timeout = window.setTimeout(() => request.abort(), 9_000);
    try {
      const value = await operation(request.signal);
      if (pending.current === request && !request.signal.aborted) finish(value);
    } catch (error) {
      if (pending.current !== request) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) onSessionLost();
      else setMessage(error instanceof ApiError ? error.message : "Conexiunea s-a întrerupt. Poți verifica lista sau reîncerca aceeași operație.");
    } finally {
      window.clearTimeout(timeout);
      if (pending.current === request) {
        pending.current = null;
        onPending(false);
        setWaiting(false);
      }
    }
  }

  function editTitle(title: string | undefined) {
    const [base, suffix] = (title ?? aiHelpSavedLabels[0]).split(" ");
    setLabel(base!);
    setNumber(suffix ?? "");
  }

  function showList() {
    setPane({ kind: "list" });
    setItems([]);
    void run(signal => listAiHelpSaved(token, signal), setItems);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pane || disabled || number && !/^[1-9]\d{0,2}$/.test(number)) return;
    const title = number ? label + " " + number : label;
    if (pane.kind === "rename") {
      void run(signal => putAiHelpSaved(token, pane.item.id, { revision: pane.item.revision, title }, signal), updated => {
        setItems(previous => previous.map(entry => entry.id === updated.id ? updated : entry));
        if (item?.id === updated.id && item.revision === pane.item.revision) onSaved(updated);
        setPane({ kind: "list" });
        setMessage("Denumirea a fost actualizată.");
      });
    } else if (pane.kind === "save" && selectedCapsules.length && !tooLarge) {
      const id = item?.id ?? identify();
      void run(signal => putAiHelpSaved(token, id, { revision: item?.revision ?? 0, title, capsules: selectedCapsules }, signal), saved => {
        onSaved(saved, selectedTurns.map(turn => turn.id));
        setPane(null);
        setMessage("Salvare confirmată pentru " + exchanges(selectedCapsules.length) + ".");
      });
    }
  }

  return <section className="ai-help-saved" id={controlsId} aria-label="Gestionare conversații AI">
    {createPortal(<div className="ai-help-saved-actions ai-help-saved-toolbar">
      <button type="button" className="ai-help-icon-button" disabled={disabled}
        aria-label="Conversație nouă" title="Conversație nouă" onClick={() => {
          if (!canReplaceConversation()) return;
          setPane(null);
          setMessage("");
          onNew();
        }}><ChatIcon name="squarePen" /></button>
      <button type="button" className="ai-help-icon-button" disabled={disabled || !turns.length || item?.expired}
        aria-label={saveLabel} title={saveLabel} aria-expanded={paneKind === "save"} aria-controls={controlsId} onClick={() => {
          if (paneKind === "save") { setPane(null); return; }
          editTitle(item?.title);
          setSelected(eligible.map(turn => turn.id));
          setMessage("");
          setPane({ kind: "save" });
        }}><ChatIcon name={item ? "bookmarkCheck" : "bookmark"} /></button>
      <button type="button" className="ai-help-icon-button" disabled={disabled} aria-expanded={showingSavedList}
        aria-label="Conversații salvate" title="Conversații salvate" aria-controls={controlsId}
        onClick={() => { if (showingSavedList) setPane(null); else showList(); }}><ChatIcon name="history" /></button>
    </div>, toolbar)}
    {message && <p role="status">{message}</p>}
    {waiting && <p role="status">Se verifică salvarea…</p>}
    {pane?.kind === "list" && <div className="ai-help-saved-panel" ref={element => { paneContent.current = element; }}
      tabIndex={-1} aria-label="Conversații salvate">
      {items.length > 0 ? <ul className="ai-help-saved-list">
        {items.map(entry => <li key={entry.id}>
          <div className="ai-help-saved-entry">
            {entry.expired ? <strong>{entry.title}</strong> :
              <button className="ai-help-saved-open" type="button" disabled={disabled} aria-label={"Deschide " + entry.title} onClick={() => {
                if (!canReplaceConversation()) return;
                void run(signal => openAiHelpSaved(token, entry.id, signal), result => { onOpen(result); setPane(null); });
              }}>{entry.title}</button>}
            <time dateTime={entry.updatedAt}>{date.format(new Date(entry.updatedAt))}</time>
            {entry.expired && <small>Salvare expirată</small>}
          </div>
          <div className="ai-help-saved-actions">
            <button type="button" disabled={disabled || entry.expired} aria-label={"Redenumește " + entry.title} onClick={() => {
              editTitle(entry.title); setMessage(""); setPane({ kind: "rename", item: entry });
            }}>Redenumește</button>
            <button type="button" disabled={disabled} aria-label={"Șterge " + entry.title} onClick={() => {
              setMessage(""); setPane({ kind: "delete", item: entry });
            }}>Șterge</button>
          </div>
        </li>)}
      </ul> : !waiting && !message && <p>Nu ai conversații salvate.</p>}
    </div>}
    {(pane?.kind === "save" || pane?.kind === "rename") && <form className="ai-help-saved-panel" onSubmit={save}
      ref={element => { paneContent.current = element; }} tabIndex={-1} aria-label={pane.kind === "save" ? "Salvează conversația" : "Redenumește conversația"}>
      {pane.kind === "save" && <>
        {item && <p className="ai-help-saved-date">{item.title} · salvare din {date.format(new Date(item.updatedAt))}</p>}
        <p>Poți salva {exchanges(eligible.length)} din {turns.length} afișate. Întrebările sunt înlocuite cu etichete neutre.</p>
        {turns.some(turn => turn.temporary) && <p>Analizele AI noi rămân temporare. Salvarea include schimburile eligibile selectate mai jos.</p>}
        {turns.length > eligible.length && <p>Asistentul salvează doar analizele ale căror date și acces le poate verifica din nou. Ghidurile și clarificările sunt excluse.</p>}
        {omitted > 0 && <p>În afara ferestrei ultimelor 12: {exchanges(omitted)}.</p>}
        {withheld > 0 && <p>Ascunse la verificare: {exchanges(withheld)}.</p>}
        {item && <p>Actualizarea înlocuiește istoricul salvat cu schimburile selectate mai jos.</p>}
        {eligible.length > 0 && <fieldset className="ai-help-saved-turns" disabled={disabled}>
          <legend>Schimburile care intră în salvare</legend>
          {eligible.map(turn => <label key={turn.id}><input type="checkbox" checked={selected.includes(turn.id)}
            onChange={event => setSelected(value => event.target.checked ? [...value, turn.id] : value.filter(id => id !== turn.id))} />
            <span>{turn.label}<small>Schimbul {turn.position}</small></span></label>)}
        </fieldset>}
        {tooLarge && <p role="status">Selecția depășește limita de dimensiune. Debifează câteva schimburi.</p>}
      </>}
      <div className="ai-help-saved-fields"><label>Denumire <select value={label} disabled={disabled} onChange={event => setLabel(event.target.value)}>
        {aiHelpSavedLabels.map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label>Număr opțional <input inputMode="numeric" pattern="[1-9][0-9]{0,2}" maxLength={3} value={number}
        disabled={disabled} onChange={event => setNumber(event.target.value.replace(/\D/g, ""))} /></label></div>
      <div className="ai-help-saved-actions ai-help-saved-confirm">
        <button type="submit" disabled={disabled || pane.kind === "save" && (!selectedCapsules.length || tooLarge)}>
          {pane.kind === "rename" ? "Salvează denumirea" : "Salvează " + exchanges(selectedCapsules.length)}</button>
        <button type="button" disabled={disabled} onClick={() => setPane(pane.kind === "rename" ? { kind: "list" } : null)}>Anulează</button>
      </div>
    </form>}
    {pane?.kind === "delete" && <div className="ai-help-saved-panel" ref={element => { paneContent.current = element; }}
      tabIndex={-1} aria-label="Confirmă ștergerea">
      <p>Ștergi salvarea „{pane.item.title}” din cont?</p>
      <div className="ai-help-saved-actions">
        <button type="button" disabled={disabled} onClick={() => {
          const removed = pane.item;
          void run(signal => deleteAiHelpSaved(token, removed.id, removed.revision, signal), () => {
            setItems(previous => previous.filter(entry => entry.id !== removed.id));
            onDeleted(removed.id);
            setPane({ kind: "list" });
            setMessage("Salvarea a fost ștearsă.");
          });
        }}>Confirmă ștergerea</button>
        <button type="button" disabled={disabled} onClick={() => setPane({ kind: "list" })}>Anulează</button>
      </div>
    </div>}
  </section>;
}
