import { aiHelpGeneralGuides, aiHelpRoutes, type AiHelpCatalog, type AiHelpGuide, type AiHelpReply, type AiHelpScreen } from "@barrels/contracts";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, type Location } from "react-router-dom";
import { ApiError, askAiHelp, getAiHelpCatalog } from "./api";
import { appNavigationState } from "./app-navigation";
import { AiHelpMarkdown, AiHelpResult } from "./AiHelpResult";
import "./ai-help.css";

type Turn = { id: string; question: string; reply?: AiHelpReply };
const mobileWidth = "(max-width: 719px)";

export function aiHelpScreen(pathname: string): AiHelpScreen {
  const path = pathname.replace(/\/$/, "");
  if (!path || path === "/new") return "home";
  if (path === "/admin/reports") return "reports";
  if (path === "/communications" || path.startsWith("/communications/")) return "communications";
  if (path === "/requests" || path === "/tasks" || path === "/inbox" || path === "/workload") return path.slice(1) as AiHelpScreen;
  return "other";
}

export function AiHelpAssistant({ token }: { token: string }) {
  const location = useLocation();
  const screen = aiHelpScreen(location.pathname);
  const panelId = useId();
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [catalog, setCatalog] = useState<AiHelpCatalog | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);
  const lastVersion = useRef<string | null>(null);
  const pending = useRef<AbortController | null>(null);
  const panel = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const historyView = useRef<HTMLDivElement>(null);
  const followsLatest = useRef(true);
  const observedViewSize = useRef<{ width: number; height: number } | null>(null);
  const hasConversation = turns.length > 0;
  const scrollToLatest = useCallback(() => {
    const view = historyView.current;
    if (view && followsLatest.current) view.scrollTop = view.scrollHeight;
  }, []);

  const clearContext = useCallback((message: string) => {
    pending.current?.abort();
    followsLatest.current = true;
    pending.current = null;
    setWorking(false);
    setTurns([]);
    setQuestion("");
    setCatalog(null);
    setNotice(message);
  }, []);

  useEffect(() => () => pending.current?.abort(), []);

  useEffect(() => {
    if (!open) return;
    let active: AbortController | null = null;
    const load = (initial: boolean) => {
      active?.abort();
      const request = new AbortController();
      active = request;
      if (initial) setCatalogLoading(true);
      void getAiHelpCatalog(token, screen, request.signal).then(result => {
        if (request.signal.aborted) return;
        if (lastVersion.current && lastVersion.current !== result.contextVersion) {
          clearContext("Accesul s-a schimbat. Conversația a fost închisă.");
        }
        lastVersion.current = result.contextVersion;
        setCatalog(result);
      }).catch((error: unknown) => {
        if (request.signal.aborted) return;
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          clearContext("Sesiunea sau accesul s-a schimbat.");
        } else setCatalog(null);
      }).finally(() => {
        if (!request.signal.aborted) setCatalogLoading(false);
      });
    };
    const onFocus = () => load(false);
    load(true);
    const poll = window.setInterval(onFocus, 30_000);
    window.addEventListener("focus", onFocus);
    return () => {
      active?.abort();
      window.clearInterval(poll);
      window.removeEventListener("focus", onFocus);
    };
  }, [open, refresh, screen, token, clearContext]);

  useEffect(() => {
    const dialog = panel.current;
    if (!open || !dialog) return;
    const media = window.matchMedia(mobileWidth);
    const viewport = window.visualViewport;
    const setViewport = () => {
      if (!media.matches || !viewport) {
        dialog.style.removeProperty("--ai-help-height");
        dialog.style.removeProperty("--ai-help-offset");
        return;
      }
      if (viewport.scale !== 1) return;
      dialog.style.setProperty("--ai-help-height", `${viewport.height}px`);
      dialog.style.setProperty("--ai-help-offset", `${viewport.offsetTop}px`);
    };
    const show = () => {
      const focused = document.activeElement;
      const focus = focused instanceof HTMLElement && dialog.contains(focused) ? focused : title.current;
      if (dialog.open) dialog.close();
      if (media.matches) dialog.showModal();
      else dialog.show();
      focus?.focus({ preventScroll: true });
      setViewport();
    };
    show();
    media.addEventListener("change", show);
    viewport?.addEventListener("resize", setViewport);
    viewport?.addEventListener("scroll", setViewport);
    return () => {
      if (dialog.open) dialog.close();
      media.removeEventListener("change", show);
      viewport?.removeEventListener("resize", setViewport);
      viewport?.removeEventListener("scroll", setViewport);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (open && hasConversation) scrollToLatest();
  }, [open, hasConversation, turns, working, notice, scrollToLatest]);

  useEffect(() => {
    const view = historyView.current;
    if (!open || !hasConversation || !view || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      observedViewSize.current = { width: view.clientWidth, height: view.clientHeight };
      scrollToLatest();
    });
    observer.observe(view);
    return () => {
      observer.disconnect();
      observedViewSize.current = null;
    };
  }, [open, hasConversation, scrollToLatest]);

  const visibleCatalog = !catalogLoading && catalog?.screen === screen ? catalog : null;
  const suggestions = visibleCatalog?.suggestions ?? aiHelpGeneralGuides;
  const canAsk = visibleCatalog?.generationEnabled === true;

  function close() {
    if (panel.current?.open) panel.current.close();
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function cancelWait() {
    pending.current?.abort();
    pending.current = null;
    setWorking(false);
    setNotice("Așteptarea a fost oprită. Cererea expediată poate fi facturată.");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = question.trim();
    if (!canAsk || !visibleCatalog || next.length < 2 || pending.current) return;
    const id = crypto.randomUUID();
    const controller = new AbortController();
    const previousQuestions = turns.filter(turn => turn.reply && !turn.reply.result && (turn.reply.status === "answered" ||
      turn.reply.status === "clarify" || (turn.reply.status === "guide" && turn.reply.sources.length > 0)))
      .slice(-2).map(turn => turn.question.slice(0, 200));
    const mostRecentContext = [...turns].reverse().find(turn => turn.reply?.result || turn.reply?.sources.length)?.reply;
    const operationalContext = visibleCatalog.operational ? mostRecentContext?.result?.filters : undefined;
    const operationalPeriodAsOf = operationalContext ? mostRecentContext?.result?.periodAsOf : undefined;
    pending.current = controller;
    followsLatest.current = true;
    setWorking(true);
    setNotice("");
    setQuestion("");
    setTurns(items => [...items.slice(-11), { id, question: next }]);
    try {
      const reply = await askAiHelp(token, {
        requestId: id, contextVersion: visibleCatalog.contextVersion, screen, question: next, previousQuestions,
        ...(visibleCatalog.operational ? { operational: true as const,
          ...(operationalContext ? { operationalContext } : {}), ...(operationalPeriodAsOf ? { operationalPeriodAsOf } : {}),
        } : {}),
      }, controller.signal);
      if (controller.signal.aborted) return;
      if (reply.status === "access_changed") {
        clearContext(reply.text);
        setRefresh(previous => previous + 1);
      } else if (reply.requestId === id) {
        setTurns(items => items.map(turn => turn.id === id ? { ...turn, reply } : turn));
      } else setNotice("Răspunsul nu a putut fi validat.");
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        clearContext("Sesiunea sau accesul s-a schimbat.");
      } else setNotice("Conexiunea s-a întrerupt. Cererea expediată poate fi facturată.");
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setWorking(false);
      }
    }
  }

  const suggestedQuestions = visibleCatalog?.operational?.suggestions?.length ? visibleCatalog.operational.suggestions :
    suggestions.map(guide => guide.title);
  const suggestionList = <div className="ai-help-guides">
    {canAsk ? suggestedQuestions.map(text => <button className="ai-help-suggestion" key={text} type="button"
      onClick={() => { setQuestion(text); input.current?.focus({ preventScroll: true }); }}>{text}</button>) :
      suggestions.map(guide => <details key={guide.id}><summary>{guide.title}</summary>
        <GuideDetails guide={guide} location={location} onNavigate={close} />
      </details>)}
  </div>;

  return <>
    <button className="ai-help-trigger" type="button" ref={trigger} title="Asistent AI" aria-label="Asistent AI"
      aria-haspopup="dialog" aria-controls={panelId} aria-expanded={open} onClick={() => {
        if (open) close();
        else { followsLatest.current = true; setCatalogLoading(true); setOpen(true); }
      }}>
      <span aria-hidden="true">✦</span>
    </button>
    <dialog className="ai-help-panel" data-operational={visibleCatalog?.operational ? "true" : undefined}
      data-expanded={expanded ? "true" : undefined} id={panelId} ref={panel} aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); close(); }}
      onKeyDown={event => {
        if (event.key === "Escape" && !window.matchMedia(mobileWidth).matches) {
          event.preventDefault();
          close();
        }
      }}>
      {open && <>
        <header className="ai-help-heading">
          <h2 ref={title} tabIndex={-1} id={titleId}>Asistent AI</h2>
          <div className="ai-help-heading-actions">
            <button type="button" className="ai-help-expand" aria-pressed={expanded}
              onClick={() => setExpanded(value => !value)}>{expanded ? "Restrânge panoul" : "Extinde panoul"}</button>
            <button type="button" className="ai-help-close" aria-label="Închide asistentul" onClick={close}>×</button>
          </div>
        </header>
        <div className="ai-help-content" ref={historyView} role="region" aria-label="Conversație și ghiduri" tabIndex={0}
          onScroll={({ currentTarget: view }) => {
            const size = observedViewSize.current;
            // A resized viewport can scroll before the observer restores its position.
            if (size && (view.clientWidth !== size.width || view.clientHeight !== size.height)) return;
            followsLatest.current = view.scrollHeight - view.clientHeight - view.scrollTop <= 24;
          }}>
          <p className="ai-help-intro">{visibleCatalog?.operational
            ? "Întreabă despre aplicație, taskurile și cererile pe care ai acces să le vezi."
            : "Întreabă cum folosești Report & Track. Folosește exemple fictive."}</p>
          {catalogLoading ? <p role="status">Se verifică accesul…</p> : !canAsk &&
            <p role="status">Răspunsurile AI sunt indisponibile. Poți consulta ghidurile.</p>}
          {canAsk && hasConversation ? <details className="ai-help-suggestions">
            <summary>Sugestii</summary>
            {suggestionList}
          </details> : suggestionList}
          {visibleCatalog && <details className="ai-help-library">
            <summary>Ghidurile aplicației</summary>
            {visibleCatalog.guides.filter(guide => canAsk || !suggestions.some(item => item.id === guide.id)).map(guide =>
              <details key={guide.id}><summary>{guide.title}</summary>
                <GuideDetails guide={guide} location={location} onNavigate={close} />
              </details>)}
          </details>}
          {visibleCatalog && <div className="ai-help-history" role="log" aria-label="Conversație">
            {turns.map(turn => <article key={turn.id}>
              <p className="ai-help-question">{turn.question}</p>
              {turn.reply && <div className="ai-help-answer">
                {turn.reply.result?.presentation ? <p className="ai-help-answer-direct">{turn.reply.text}</p> :
                  <AiHelpMarkdown text={turn.reply.text} />}
                {turn.reply.result && <AiHelpResult result={turn.reply.result} location={location} onNavigate={close} />}
                {turn.reply.sources.length > 0 && <div className="ai-help-sources" aria-label="Surse">
                  {turn.reply.sources.map(guide => <details key={guide.id}><summary>{guide.title}</summary>
                    <GuideDetails guide={guide} location={location} onNavigate={close} />
                  </details>)}
                </div>}
              </div>}
            </article>)}
          </div>}
          {working && <p role="status" className="ai-help-progress">Se pregătește răspunsul…</p>}
          {notice && <p role="status">{notice}</p>}
        </div>
        {(canAsk || working) && <form className="ai-help-compose" onSubmit={submit}>
          <label htmlFor={`${panelId}-question`}>Întrebarea ta</label>
          <textarea ref={input} id={`${panelId}-question`} rows={2} maxLength={600}
            value={question} onChange={event => setQuestion(event.target.value)} />
          <div className="ai-help-compose-actions">
            {working && <button className="ai-help-stop" type="button" aria-label="Oprește așteptarea"
              title="Oprește așteptarea" onClick={cancelWait}><span aria-hidden="true">■</span></button>}
            <button type="submit" disabled={working || !canAsk || question.trim().length < 2}>Trimite</button>
          </div>
        </form>}
      </>}
    </dialog>
  </>;
}

function GuideDetails({ guide, location, onNavigate }: { guide: AiHelpGuide; location: Location; onNavigate(): void }) {
  return <>
    <ol>{guide.steps.map(step => <li key={step}>{step}</li>)}</ol>
    <Link to={aiHelpRoutes[guide.route]} state={appNavigationState(location)} onClick={event => {
      if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onNavigate();
    }}>Deschide secțiunea</Link>
  </>;
}
