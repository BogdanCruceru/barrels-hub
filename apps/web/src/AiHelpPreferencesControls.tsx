import { aiHelpDefaultPreferences, type AiHelpPreferences } from "@barrels/contracts";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, putAiHelpPreferences } from "./api";

export function AiHelpPreferencesControls({ token, accountId, preferences, onChange, onSessionLost }: {
  token: string;
  accountId: string;
  preferences: AiHelpPreferences | null;
  onChange(preferences: AiHelpPreferences | null): void;
  onSessionLost(): void;
}) {
  const [draft, setDraft] = useState<AiHelpPreferences | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const values = draft ?? preferences ?? aiHelpDefaultPreferences;

  useEffect(() => () => pending.current?.abort(), []);

  async function save(next: AiHelpPreferences | null) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage("");
    try {
      const result = await putAiHelpPreferences(token, accountId, next, controller.signal);
      if (controller.signal.aborted) return;
      onChange(result.preferences);
      setDraft(null);
      setMessage(next ? "Preferințele au fost salvate." : "Preferințele au fost resetate.");
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) onSessionLost();
      else setMessage("Salvarea nu a putut fi confirmată. Verifică preferințele sau reîncearcă.");
    } finally {
      if (!controller.signal.aborted) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save(values);
  }

  return <details className="ai-help-preferences">
    <summary>Preferințele asistentului</summary>
    <form onSubmit={submit} aria-busy={busy || undefined}>
      <fieldset disabled={busy}>
        <label>Nivel de detaliu
          <select value={values.detail} onChange={event =>
            setDraft({ ...values, detail: event.target.value as AiHelpPreferences["detail"] })}>
            <option value="short">Scurt</option>
            <option value="balanced">Echilibrat</option>
            <option value="detailed">Detaliat</option>
          </select>
        </label>
        <label>Stil
          <select value={values.style} onChange={event =>
            setDraft({ ...values, style: event.target.value as AiHelpPreferences["style"] })}>
            <option value="conversational">Conversațional</option>
            <option value="structured">Structurat</option>
            <option value="managerial">Sinteză managerială</option>
          </select>
        </label>
        <label className="ai-help-preference-check"><input type="checkbox" checked={values.practicalRecommendations} onChange={event =>
          setDraft({ ...values, practicalRecommendations: event.target.checked })} /> Recomandări practice</label>
        <label className="ai-help-preference-check"><input type="checkbox" checked={values.adaptedSuggestions} onChange={event =>
          setDraft({ ...values, adaptedSuggestions: event.target.checked })} /> Sugestii adaptate responsabilităților</label>
        <div className="ai-help-preferences-actions">
          <button type="submit">Salvează preferințele</button>
          <button type="button" onClick={() => void save(null)}>Resetează</button>
        </div>
      </fieldset>
      {message && <p role="status">{message}</p>}
    </form>
  </details>;
}
