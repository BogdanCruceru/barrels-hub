import { aiHelpSavedLabels, aiHelpSavedLimits, type AiHelpSavedOpen, type AiHelpSavedSummary } from "@barrels/contracts";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, deleteAiHelpSaved, listAiHelpSaved, openAiHelpSaved, putAiHelpSaved } from "./api";

type Pane = { kind: "list" | "save" } | { kind: "rename" | "delete"; item: AiHelpSavedSummary } | null;
type Props = {
  token: string; busy: boolean; item: AiHelpSavedSummary | null;
  turns: readonly { id: string; capsule?: string }[]; omitted: number; withheld: number;
  identify(): string; onNew(): void; onOpen(result: AiHelpSavedOpen): void; onSaved(item: AiHelpSavedSummary): void;
  onDeleted(id: string): void; onPending(pending: boolean): void; onSessionLost(): void;
};

const date = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", dateStyle: "short" });
const exchanges = (count: number) => count + (count === 1 ? " schimb" : " schimburi");

export function AiHelpSavedControls({ token, busy, item, turns, omitted, withheld, identify, onNew, onOpen,
  onSaved, onDeleted, onPending, onSessionLost }: Props) {
  const [pane, setPane] = useState<Pane>(null);
  const [items, setItems] = useState<AiHelpSavedSummary[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [label, setLabel] = useState<string>(aiHelpSavedLabels[0]);
  const [number, setNumber] = useState("");
  const [message, setMessage] = useState("");
  const [waiting, setWaiting] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const eligible = turns.flatMap((turn, index) => turn.capsule ? [{ id: turn.id, position: index + 1, capsule: turn.capsule }] : []);
  const selectedCapsules = eligible.filter(turn => selected.includes(turn.id)).map(turn => turn.capsule);
  const tooLarge = selectedCapsules.reduce((size, value) => size + value.length, 0) > aiHelpSavedLimits.request;
  const disabled = busy || waiting;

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
        onSaved(saved);
        setPane(null);
        setMessage("Salvare confirmată pentru " + exchanges(selectedCapsules.length) + ".");
      });
    }
  }

  return <section className="ai-help-saved" aria-label="Gestionare conversații AI">
    <div className="ai-help-saved-actions">
      <button type="button" disabled={disabled} onClick={() => { setPane(null); setMessage(""); onNew(); }}>Conversație nouă</button>
      <button type="button" disabled={disabled || !turns.length || item?.expired} onClick={() => {
        editTitle(item?.title); setSelected(eligible.map(turn => turn.id)); setMessage(""); setPane({ kind: "save" });
      }}>{item ? "Actualizează salvarea" : "Salvează conversația"}</button>
      <button type="button" disabled={disabled} aria-expanded={pane?.kind === "list"}
        onClick={() => { if (pane?.kind === "list") setPane(null); else showList(); }}>Conversații salvate</button>
    </div>
    {item && <p className="ai-help-saved-date">{item.title} · salvare din {date.format(new Date(item.updatedAt))}</p>}
    {message && <p role="status">{message}</p>}
    {waiting && <p role="status">Se verifică salvarea…</p>}
    {pane?.kind === "list" && <div className="ai-help-saved-panel">
      {items.length > 0 ? <ul className="ai-help-saved-list">
        {items.map(entry => <li key={entry.id}>
          <strong>{entry.title}</strong> · {entry.expired ? "Salvare expirată" : date.format(new Date(entry.updatedAt))}
          <div className="ai-help-saved-actions">
            <button type="button" disabled={disabled || entry.expired} aria-label={"Deschide " + entry.title} onClick={() => {
              void run(signal => openAiHelpSaved(token, entry.id, signal), result => { onOpen(result); setPane(null); });
            }}>Deschide</button>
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
    {(pane?.kind === "save" || pane?.kind === "rename") && <form className="ai-help-saved-panel" onSubmit={save}>
      {pane.kind === "save" && <>
        <p>{exchanges(eligible.length)} {eligible.length === 1 ? "eligibil" : "eligibile"} din {turns.length} afișate.
          {" "}Întrebările salvate folosesc etichete standard.</p>
        {turns.length > eligible.length && <p>Selecția exclude {exchanges(turns.length - eligible.length)} fără dovadă eligibilă.</p>}
        {omitted > 0 && <p>În afara ferestrei ultimelor 12: {exchanges(omitted)}.</p>}
        {withheld > 0 && <p>Ascunse la verificare: {exchanges(withheld)}.</p>}
        {item && <p>Actualizarea înlocuiește istoricul salvat cu schimburile selectate mai jos.</p>}
        {eligible.length > 0 && turns.length > 1 && <fieldset disabled={disabled}>
          <legend>Schimburile care intră în salvare</legend>
          {eligible.map(turn => <label key={turn.id}><input type="checkbox" checked={selected.includes(turn.id)}
            onChange={event => setSelected(value => event.target.checked ? [...value, turn.id] : value.filter(id => id !== turn.id))} />
            Schimbul {turn.position}</label>)}
        </fieldset>}
        {tooLarge && <p role="status">Selecția depășește limita de dimensiune. Debifează câteva schimburi.</p>}
      </>}
      <label>Denumire <select value={label} disabled={disabled} onChange={event => setLabel(event.target.value)}>
        {aiHelpSavedLabels.map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label>Număr opțional <input inputMode="numeric" pattern="[1-9][0-9]{0,2}" maxLength={3} value={number}
        disabled={disabled} onChange={event => setNumber(event.target.value.replace(/\D/g, ""))} /></label>
      <div className="ai-help-saved-actions">
        <button type="submit" disabled={disabled || pane.kind === "save" && (!selectedCapsules.length || tooLarge)}>
          {pane.kind === "rename" ? "Salvează denumirea" : "Salvează " + exchanges(selectedCapsules.length)}</button>
        <button type="button" disabled={disabled} onClick={() => setPane(pane.kind === "rename" ? { kind: "list" } : null)}>Anulează</button>
      </div>
    </form>}
    {pane?.kind === "delete" && <div className="ai-help-saved-panel">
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
