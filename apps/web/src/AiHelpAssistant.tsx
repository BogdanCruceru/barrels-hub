import { aiHelpGeneralGuides, aiHelpRoutes, type AiHelpCatalog, type AiHelpGuide, type AiHelpReply, type AiHelpScreen } from "@barrels/contracts";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, type Location } from "react-router-dom";
import { ApiError, askAiHelp, getAiHelpCatalog } from "./api";
import { appNavigationState } from "./app-navigation";
import { aiHelpTextPrefix, AiHelpMarkdown, AiHelpResult } from "./AiHelpResult";
import "./ai-help.css";

type Turn = { id: string; question: string; reply?: AiHelpReply };
const mobileWidth = "(max-width: 719px)";
const reducedMotion = "(prefers-reduced-motion: reduce)";
const firstReveal = 24;
const revealInterval = 32;
const maxRevealDuration = 2_240;

function narrativeLength(reply: AiHelpReply) {
  const narrative = reply.result?.presentation;
  return reply.text.length + (narrative?.conclusions.reduce((total, text) => total + text.length, 0) ?? 0) +
    (narrative?.recommendations.reduce((total, item) => total + item.text.length, 0) ?? 0);
}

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
  const [revealing, setRevealing] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);
  const lastVersion = useRef<string | null>(null);
  const pending = useRef<AbortController | null>(null);
  const panel = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const showComplete = useRef<HTMLButtonElement>(null);
  const historyView = useRef<HTMLDivElement>(null);
  const history = useRef<HTMLDivElement>(null);
  const followsLatest = useRef(true);
  const followFrame = useRef<number | null>(null);
  const lastScrollTop = useRef(0);
  const observedViewSize = useRef<{ width: number; height: number } | null>(null);
  const hasConversation = turns.length > 0;
  const stopFollowing = useCallback(() => {
    if (followFrame.current !== null) cancelAnimationFrame(followFrame.current);
    followFrame.current = null;
  }, []);
  const scrollToLatest = useCallback((gradually = false) => {
    const view = historyView.current;
    if (!view || !followsLatest.current) return;
    if (!gradually || window.matchMedia(reducedMotion).matches) {
      stopFollowing();
      view.scrollTop = view.scrollHeight;
      lastScrollTop.current = view.scrollTop;
      return;
    }
    if (followFrame.current !== null) return;
    let lastFrame = performance.now();
    const follow = (now: number) => {
      followFrame.current = null;
      if (!followsLatest.current || historyView.current !== view) return;
      const distance = view.scrollHeight - view.clientHeight - view.scrollTop;
      if (distance <= 1) return;
      const fraction = Math.min(1, Math.max(0, now - lastFrame) / 64);
      lastFrame = now;
      view.scrollTop += Math.min(40, Math.max(1, Math.ceil(distance * fraction)));
      followFrame.current = requestAnimationFrame(follow);
    };
    followFrame.current = requestAnimationFrame(follow);
  }, [stopFollowing]);

  const finishReveal = useCallback((id: string) => {
    if (showComplete.current && document.activeElement === showComplete.current) {
      input.current?.focus({ preventScroll: true });
    }
    setRevealing(current => current === id ? null : current);
  }, []);

  const clearContext = useCallback((message: string) => {
    pending.current?.abort();
    stopFollowing();
    followsLatest.current = true;
    lastScrollTop.current = 0;
    pending.current = null;
    setWorking(false);
    setRevealing(null);
    setTurns([]);
    setQuestion("");
    setCatalog(null);
    setNotice(message);
  }, [stopFollowing]);

  useEffect(() => () => {
    pending.current?.abort();
    stopFollowing();
  }, [stopFollowing]);

  useEffect(() => {
    if (!open) return;
    let active: AbortController | null = null;
    const load = (initial: boolean) => {
      active?.abort();
      const request = new AbortController();
      active = request;
      if (initial) {
        setRevealing(null);
        setCatalogLoading(true);
      }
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
    if (open && hasConversation) scrollToLatest(!working && !!turns.at(-1)?.reply);
  }, [open, hasConversation, turns, working, revealing, notice, scrollToLatest]);

  const visibleCatalog = !catalogLoading && catalog?.screen === screen ? catalog : null;
  const showingConversation = !!visibleCatalog && hasConversation;
  useEffect(() => {
    const view = historyView.current;
    const content = history.current;
    if (!open || !showingConversation || !view || !content || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(entries => {
      const viewportChanged = entries.some(entry => entry.target === view);
      if (viewportChanged) observedViewSize.current = { width: view.clientWidth, height: view.clientHeight };
      scrollToLatest(!viewportChanged);
    });
    observer.observe(view);
    observer.observe(content);
    return () => {
      observer.disconnect();
      observedViewSize.current = null;
    };
  }, [open, showingConversation, scrollToLatest]);

  const suggestions = visibleCatalog?.suggestions ?? aiHelpGeneralGuides;
  const canAsk = visibleCatalog?.generationEnabled === true;

  function close() {
    stopFollowing();
    lastScrollTop.current = 0;
    setRevealing(null);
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
    setRevealing(null);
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
        if (panel.current?.open && !window.matchMedia(reducedMotion).matches && narrativeLength(reply) > firstReveal &&
          (reply.result || ["answered", "guide", "clarify"].includes(reply.status))) setRevealing(id);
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
            {revealing && <button type="button" ref={showComplete} className="ai-help-show-complete"
              aria-label="Afișează răspunsul complet" title="Afișează răspunsul complet"
              onClick={() => finishReveal(revealing)}><span aria-hidden="true">»</span></button>}
            <button type="button" className="ai-help-expand" aria-pressed={expanded}
              onClick={() => setExpanded(value => !value)}>{expanded ? "Restrânge panoul" : "Extinde panoul"}</button>
            <button type="button" className="ai-help-close" aria-label="Închide asistentul" onClick={close}>×</button>
          </div>
        </header>
        <div className="ai-help-content" ref={historyView} role="region" aria-label="Conversație și ghiduri" tabIndex={0}
          onWheel={event => {
            if (event.deltaY >= 0) return;
            followsLatest.current = false;
            stopFollowing();
          }}
          onScroll={({ currentTarget: view }) => {
            const previous = lastScrollTop.current;
            const top = view.scrollTop;
            lastScrollTop.current = top;
            const size = observedViewSize.current;
            // A resized viewport can scroll before the observer restores its position.
            if (size && (view.clientWidth !== size.width || view.clientHeight !== size.height)) return;
            const distance = view.scrollHeight - view.clientHeight - top;
            if (distance <= 2 || top > previous && distance <= 32) {
              followsLatest.current = true;
              if (revealing) scrollToLatest(true);
            } else if (top < previous - 1) {
              // Compare delivered scroll positions. WebKit can deliver a scroll event after a newer frame.
              followsLatest.current = false;
              stopFollowing();
            }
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
          {visibleCatalog && <div ref={history} className="ai-help-history" role="log" aria-label="Conversație">
            {turns.map(turn => <article key={turn.id}>
              <p className="ai-help-question">{turn.question}</p>
              {turn.reply && <AiHelpAnswer reply={turn.reply} revealing={revealing === turn.id} location={location}
                onNavigate={close} onProgress={scrollToLatest} onComplete={finishReveal} />}
            </article>)}
          </div>}
          {working && <p role="status" className="ai-help-progress">Se pregătește răspunsul…</p>}
          {notice && <p role="status">{notice}</p>}
        </div>
        {(canAsk || working) && <form className="ai-help-compose" onSubmit={submit}>
          <label className="sr-only" htmlFor={`${panelId}-question`}>Întrebarea ta</label>
          <textarea ref={input} id={`${panelId}-question`} rows={2} maxLength={600} placeholder="Cu ce te pot ajuta?"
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

function AiHelpAnswer({ reply, revealing, location, onNavigate, onProgress, onComplete }: {
  reply: AiHelpReply; revealing: boolean; location: Location; onNavigate(): void;
  onProgress(gradually: boolean): void; onComplete(id: string): void;
}) {
  const [visible, setVisible] = useState(firstReveal);
  const total = narrativeLength(reply);
  const id = reply.requestId;
  useEffect(() => {
    if (!revealing) return;
    const media = window.matchMedia(reducedMotion);
    const completeIfReduced = () => { if (media.matches) onComplete(id); };
    if (media.matches) {
      completeIfReduced();
      return;
    }
    const remaining = total - firstReveal;
    const duration = Math.min(maxRevealDuration, Math.ceil(remaining / 7) * revealInterval);
    const started = performance.now();
    const timer = window.setInterval(() => {
      const elapsed = Math.min(duration, performance.now() - started);
      setVisible(firstReveal + Math.floor(remaining * elapsed / duration));
      if (elapsed === duration) {
        window.clearInterval(timer);
        onComplete(id);
      }
    }, revealInterval);
    media.addEventListener("change", completeIfReduced);
    return () => {
      window.clearInterval(timer);
      media.removeEventListener("change", completeIfReduced);
    };
  }, [id, onComplete, revealing, total]);

  useLayoutEffect(() => {
    if (revealing) onProgress(true);
  }, [revealing, visible, onProgress]);

  // The API has already validated this reply. Only its presentation is incremental.
  const characters = revealing ? visible : undefined;
  return <div className="ai-help-answer" aria-busy={revealing || undefined}>
    {reply.result?.presentation ? <p className="ai-help-answer-direct">{aiHelpTextPrefix(reply.text, characters)}</p> :
      <AiHelpMarkdown text={reply.text} characters={characters} />}
    {reply.result && (!revealing || reply.result.presentation && visible > reply.text.length) &&
      <AiHelpResult result={reply.result} location={location} onNavigate={onNavigate}
        narrativeCharacters={revealing ? visible - reply.text.length : undefined} />}
    {!revealing && reply.sources.length > 0 && <div className="ai-help-sources" aria-label="Surse">
      {reply.sources.map(guide => <details key={guide.id}><summary>{guide.title}</summary>
        <GuideDetails guide={guide} location={location} onNavigate={onNavigate} />
      </details>)}
    </div>}
  </div>;
}

function GuideDetails({ guide, location, onNavigate }: { guide: AiHelpGuide; location: Location; onNavigate(): void }) {
  return <>
    <ol>{guide.steps.map(step => <li key={step}>{step}</li>)}</ol>
    <Link to={aiHelpRoutes[guide.route]} state={appNavigationState(location)} onClick={event => {
      if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onNavigate();
    }}>Deschide secțiunea</Link>
  </>;
}
