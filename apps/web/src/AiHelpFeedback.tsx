import { aiHelpFeedbackReasons, type AiHelpFeedbackUpdate } from "@barrels/contracts";
import { useEffect, useRef, useState } from "react";
import { ApiError, setAiHelpFeedback } from "./api";

export type FeedbackState = AiHelpFeedbackUpdate & { uncertain?: AiHelpFeedbackUpdate; notice?: string };
const initialFeedback: FeedbackState = { vote: null, reason: null, revision: 0 };

export function AiHelpFeedback({ token, answerId, state = initialFeedback, onChange }: {
  token: string;
  answerId: string;
  state?: FeedbackState;
  onChange(next: FeedbackState): void;
}) {
  const request = useRef<AbortController | null>(null);
  const [working, setWorking] = useState(false);
  useEffect(() => {
    setWorking(false);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [token, answerId]);

  async function send(input: AiHelpFeedbackUpdate) {
    if (request.current) return;
    const abort = new AbortController();
    request.current = abort;
    setWorking(true);
    onChange({ ...state, uncertain: input, notice: undefined });
    try {
      const result = await setAiHelpFeedback(token, answerId, input, abort.signal);
      if (abort.signal.aborted) return;
      const { vote, reason, revision, applied } = result;
      onChange({ vote, reason, revision, notice: applied ? "Evaluarea a fost actualizată." : "Evaluarea curentă a fost încărcată." });
    } catch (error) {
      if (abort.signal.aborted) return;
      const terminal = error instanceof ApiError && [401, 403, 404].includes(error.status);
      onChange({ ...state, uncertain: terminal ? undefined : input,
        notice: terminal ? "Evaluarea nu mai este disponibilă." : "Rezultatul nu a putut fi confirmat." });
    } finally {
      if (request.current === abort) {
        request.current = null;
        setWorking(false);
      }
    }
  }

  function selectVote(vote: "positive" | "negative") {
    void send({ vote: state.vote === vote ? null : vote, reason: null, revision: state.revision });
  }

  const wait = working || !!state.uncertain;
  return <div className="ai-help-feedback" role="group" aria-label="Evaluarea răspunsului">
    <button className="ai-help-action" type="button" disabled={wait} aria-pressed={state.vote === "positive"}
      aria-label="Răspuns util" title="Răspuns util" onClick={() => selectVote("positive")}>👍</button>
    <button className="ai-help-action" type="button" disabled={wait} aria-pressed={state.vote === "negative"}
      aria-label="Răspuns neutil" title="Răspuns neutil" onClick={() => selectVote("negative")}>👎</button>
    {state.vote === "negative" && <label>Motiv opțional
      <select value={state.reason ?? ""} disabled={wait} onChange={event => {
        const reason = event.currentTarget.value as AiHelpFeedbackUpdate["reason"] | "";
        void send({ vote: "negative", reason: reason || null, revision: state.revision });
      }}>
        <option value="">Fără motiv ales</option>
        {Object.entries(aiHelpFeedbackReasons).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
      </select>
    </label>}
    {!working && state.uncertain && <button className="ai-help-action" type="button"
      onClick={() => void send(state.uncertain!)}>Verifică evaluarea</button>}
    {state.notice && <p className="ai-help-action-note" role="status">{state.notice}</p>}
  </div>;
}
