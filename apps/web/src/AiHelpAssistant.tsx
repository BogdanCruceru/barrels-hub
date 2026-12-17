import { aiHelpContextualPresentation, aiHelpDefaultPreferences, aiHelpGeneralGuides, aiHelpRoutes, splitAiHelpFormat, type AiHelpCatalog, type AiHelpGuide,
  type AiHelpReply, type AiHelpRevalidation, type AiHelpSavedOpen, type AiHelpSavedSummary, type AiHelpScreen } from "@barrels/contracts";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, type Location } from "react-router-dom";
import { ApiError, askAiHelp, getAiHelpCatalog, revalidateAiHelp } from "./api";
import { appNavigationState } from "./app-navigation";
import { ChatIcon } from "./communications/ChatIcon";
import { confirmDiscardDraft } from "./NavigationLeaveGuard";
import { AiHelpCopy } from "./AiHelpCopy";
import { AiHelpFeedback, type FeedbackState } from "./AiHelpFeedback";
import { AiHelpSavedControls } from "./AiHelpSavedControls";
import { AiHelpPreferencesControls } from "./AiHelpPreferencesControls";
import { aiHelpShortLead, aiHelpTextPrefix, AiHelpMarkdown, AiHelpResult, type AiHelpAnswerFormat } from "./AiHelpResult";
import "./ai-help.css";

type Turn = { id: string; question: string; reply?: AiHelpReply; feedback?: FeedbackState; format?: AiHelpAnswerFormat };
const mobileWidth = "(max-width: 719px)";
const reducedMotion = "(prefers-reduced-motion: reduce)";
const firstReveal = 40;
const revealInterval = 32;
const maxRevealDuration = 1_280;
const analysisDate = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", dateStyle: "short", timeStyle: "short" });
const revalidationUnavailable = "Conversația este ascunsă până când accesul poate fi verificat din nou.";

function resultEvidence(turn: Turn): AiHelpRevalidation["results"][number] | undefined {
  const { reply } = turn;
  const data = reply?.result;
  if (!data || !reply.operationalProof) return;
  return { id: turn.id, filters: data.filters, asOf: data.asOf, periodAsOf: data.periodAsOf,
    selection: reply.operationalSelection, checkedAt: reply.operationalCheckedAt, proof: reply.operationalProof,
    ...(reply.semanticReceipt ? { semanticReceipt: reply.semanticReceipt } : {}) };
}

function savedTurnLabel(turn: Turn) {
  const view = turn.reply?.result?.filters.view;
  const goal = turn.reply?.operationalObjective?.goal;
  if (view === "tasks" && goal === "prioritize") return "Identificarea taskului prioritar";
  switch (view) {
    case "attention": return "Analiza priorităților operaționale";
    case "tasks": return "Analiza taskurilor și termenelor";
    case "request": return "Analiza unei cereri";
    case "requests": return "Analiza cererilor";
    case "inbox": case "decisions": return "Analiza situațiilor din Inbox";
    case "workload": return "Analiza lucrărilor care cer intervenție";
    case "report": return "Sinteză de activitate";
    default: return "Analiză operațională";
  }
}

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

export function AiHelpAssistant({ token, accountId, showLabel }: { token: string; accountId: string; showLabel?: boolean }) {
  const location = useLocation();
  const screen = aiHelpScreen(location.pathname);
  const panelId = useId();
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [catalog, setCatalog] = useState<AiHelpCatalog | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const turnsRef = useRef(turns);
  useLayoutEffect(() => { turnsRef.current = turns; }, [turns]);
  const [question, setQuestion] = useState("");
  const [pendingWork, setPendingWork] = useState<"response" | "presentation" | null>(null);
  const working = pendingWork !== null;
  const [savedItem, setSavedItem] = useState<AiHelpSavedSummary | null>(null);
  const savedTurnIds = useRef<ReadonlySet<string>>(new Set());
  const [savedToolbar, setSavedToolbar] = useState<HTMLDivElement | null>(null);
  const draftSavedId = useRef<string | null>(null);
  const [savingBusy, setSavingBusy] = useState(false);
  const [managingSaved, setManagingSaved] = useState(false);
  const [omitted, setOmitted] = useState(0);
  const [withheld, setWithheld] = useState(0);
  const [contextIncomplete, setContextIncomplete] = useState(false);
  const [revealing, setRevealing] = useState<string | null>(null);
  const [canJumpToEnd, setCanJumpToEnd] = useState(false);
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);
  const lastVersion = useRef<string | null>(null);
  const preferenceWrites = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const panel = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const externalTrigger = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!showLabel) return;
    const launch = (event: Event) => {
      if (!open) {
        externalTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setCatalogLoading(true);
        setOpen(true);
      }
      if ((event as CustomEvent).detail?.suggest) setQuestion(current => current || "Ce necesită atenție?");
      if (open) input.current?.focus();
    };
    window.addEventListener("report-track:assistant",launch);
    return () => window.removeEventListener("report-track:assistant",launch);
  },[showLabel,open]);
  const title = useRef<HTMLHeadingElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const showComplete = useRef<HTMLButtonElement>(null);
  const historyView = useRef<HTMLDivElement>(null);
  const historyContent = useRef<HTMLDivElement>(null);
  const latestQuestion = useRef<HTMLParagraphElement>(null);
  const latestReply = useRef<HTMLDivElement>(null);
  const jumpButton = useRef<HTMLButtonElement>(null);
  const questionToPosition = useRef<string | null>(null);
  const latestId = turns.at(-1)?.id;
  const latestFormat = turns.at(-1)?.format;
  const hasConversation = latestId !== undefined;

  const updateJumpVisibility = useCallback(() => {
    const view = historyView.current;
    const end = latestReply.current;
    const hasMore = !!view && !!end &&
      end.getBoundingClientRect().bottom > view.getBoundingClientRect().top + view.clientHeight + 1;
    if (!hasMore && jumpButton.current && jumpButton.current === document.activeElement) {
      view?.focus({ preventScroll: true });
    }
    setCanJumpToEnd(hasMore);
  }, []);

  const finishReveal = useCallback((id: string) => {
    if (showComplete.current && document.activeElement === showComplete.current) {
      input.current?.focus({ preventScroll: true });
    }
    setRevealing(current => current === id ? null : current);
  }, []);

  const clearContext = useCallback((message: string) => {
    pending.current?.abort();
    pending.current = null;
    questionToPosition.current = null;
    setPendingWork(null);
    setRevealing(null);
    setSavedItem(null);
    setSavingBusy(false);
    setManagingSaved(false);
    setOmitted(0);
    setWithheld(0);
    setContextIncomplete(false);
    savedTurnIds.current = new Set();
    draftSavedId.current = null;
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
      if (active) return;
      const request = new AbortController();
      const writesAtStart = preferenceWrites.current;
      active = request;
      if (initial) {
        setRevealing(null);
        setCatalogLoading(true);
      }
      const candidates = turnsRef.current.flatMap(turn => resultEvidence(turn) ?? []);
      const removeWithdrawn = (visible: readonly string[]) => {
        const currentProofs = new Map(turnsRef.current.map(turn => [turn.id, turn.reply?.operationalProof]));
        const revoked = new Set(candidates.filter(item => !visible.includes(item.id) && currentProofs.get(item.id) === item.proof)
          .map(item => item.id));
        if (!revoked.size) return;
        const previous = turnsRef.current.findLast(turn => turn.reply?.result || turn.reply?.sources.length);
        if (previous && revoked.has(previous.id)) setContextIncomplete(true);
        setRevealing(id => id && revoked.has(id) ? null : id);
        setTurns(items => items.filter(turn => !revoked.has(turn.id)));
        setWithheld(count => count + revoked.size);
        setNotice("Rezultatele anterioare care nu mai pot fi verificate au fost retrase.");
      };
      const suspend = () => {
        setRevealing(null);
        setCatalog(null);
        if (candidates.length) setNotice(revalidationUnavailable);
      };
      const timer = window.setTimeout(() => {
        if (active !== request) return;
        active = null;
        request.abort();
        suspend();
        setCatalogLoading(false);
      }, 8_000);
      void getAiHelpCatalog(token, screen, request.signal, true).then(async result => {
        if (request.signal.aborted) return;
        if (lastVersion.current && lastVersion.current !== result.contextVersion) {
          clearContext("Accesul s-a schimbat. Conversația a fost închisă.");
        } else if (candidates.length) {
          if (!result.revalidation) { suspend(); return; }
          const compatible = candidates.filter(item => (!item.semanticReceipt || result.semantic) && (!item.checkedAt || result.savedConversations) &&
            (result.operationalSelections || !item.selection && !item.filters.attentionFacets && !item.filters.taskOrder && !item.filters.activePastDeadline));
          const checked = compatible.length ? await revalidateAiHelp(token, {
            contextVersion: result.contextVersion, results: compatible,
          }, request.signal) : { visible: [] };
          if (request.signal.aborted) return;
          removeWithdrawn(checked.visible);
        }
        lastVersion.current = result.contextVersion;
        setNotice(current => current === revalidationUnavailable ? "" : current);
        setCatalog(current => {
          if (current?.personalization && result.personalization && writesAtStart !== preferenceWrites.current &&
              current.contextVersion === result.contextVersion) {
            return { ...result, personalization: { ...result.personalization, preferences: current.personalization.preferences } };
          }
          return result;
        });
      }).catch((error: unknown) => {
        if (request.signal.aborted) return;
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          clearContext("Sesiunea sau accesul s-a schimbat.");
        } else suspend();
      }).finally(() => {
        window.clearTimeout(timer);
        if (active === request) {
          active = null;
          setCatalogLoading(false);
        }
      });
    };
    const onFocus = () => load(false);
    load(true);
    const poll = window.setInterval(onFocus, 30_000);
    window.addEventListener("focus", onFocus);
    return () => {
      const request = active;
      active = null;
      request?.abort();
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
    if (!latestId || questionToPosition.current !== latestId) return;
    questionToPosition.current = null;
    const view = historyView.current;
    const question = latestQuestion.current;
    if (!view || !question) return;
    const bounds = question.getBoundingClientRect();
    const replyRoom = Math.min(80, view.clientHeight / 2);
    const hiddenQuestion = Math.max(0, bounds.height + replyRoom - view.clientHeight);
    view.scrollTop += bounds.top - view.getBoundingClientRect().top - 8 + hiddenQuestion;
    updateJumpVisibility();
  }, [latestId, latestFormat, updateJumpVisibility]);

  const visibleCatalog = !catalogLoading && catalog?.screen === screen ? catalog : null;
  const showingConversation = open && !!visibleCatalog && hasConversation;
  useEffect(() => { if (!visibleCatalog?.savedConversations) setSavingBusy(false); }, [visibleCatalog?.savedConversations]);
  useLayoutEffect(() => {
    updateJumpVisibility();
    const view = historyView.current;
    const content = historyContent.current;
    const end = latestReply.current;
    if (!showingConversation || !view || !content || !end || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateJumpVisibility);
    // The latest reply can grow inside its reserved space without changing the total height.
    observer.observe(view);
    observer.observe(content);
    observer.observe(end);
    return () => observer.disconnect();
  }, [latestId, showingConversation, updateJumpVisibility]);

  const suggestions = visibleCatalog?.suggestions ?? aiHelpGeneralGuides;
  const canAsk = visibleCatalog?.generationEnabled === true;
  const personalization = visibleCatalog?.personalization;

  function close() {
    questionToPosition.current = null;
    setRevealing(null);
    if (panel.current?.open) panel.current.close();
    setOpen(false);
    (externalTrigger.current?.isConnected ? externalTrigger.current : trigger.current)?.focus({ preventScroll: true });
    externalTrigger.current = null;
  }

  function jumpToEnd() {
    const view = historyView.current;
    if (!view) return;
    view.scrollTop = view.scrollHeight;
    updateJumpVisibility();
  }

  function cancelWait() {
    pending.current?.abort();
    pending.current = null;
    setPendingWork(null);
    setNotice(pendingWork === "presentation" ? "Reformatarea a fost oprită." :
      "Așteptarea a fost oprită. Cererea expediată poate fi facturată.");
  }

  function canReplaceConversation() {
    const hasUnsavedContent = question.trim().length > 0 || turns.some(turn => !savedTurnIds.current.has(turn.id));
    return !hasUnsavedContent || confirmDiscardDraft("Renunți la conținutul nesalvat al conversației?");
  }

  function newConversation() {
    questionToPosition.current = null;
    setRevealing(null);
    setTurns([]);
    setSavedItem(null);
    setWithheld(0);
    setContextIncomplete(false);
    setOmitted(0);
    savedTurnIds.current = new Set();
    draftSavedId.current = null;
    setQuestion("");
    setNotice("");
    input.current?.focus();
  }

  function loadSaved(result: AiHelpSavedOpen) {
    const loaded = result.turns.map(turn => ({ id: turn.reply.requestId, ...turn }));
    setRevealing(null);
    setTurns(loaded);
    setSavedItem(result.item);
    savedTurnIds.current = new Set(loaded.map(turn => turn.id));
    setOmitted(0);
    draftSavedId.current = result.item.id;
    questionToPosition.current = loaded.at(-1)?.id ?? null;
    setQuestion("");
    const { access, changed, unverified } = result.withheld;
    setWithheld(access + changed + unverified);
    setContextIncomplete(access + changed + unverified > 0);
    const reasons = [access && access + " cu acces sau context schimbat", changed && changed + " cu date schimbate",
      unverified && unverified + " cu sursă care nu mai poate fi verificată"].filter(Boolean);
    setNotice(reasons.length ? "Schimburi ascunse la redeschidere: " + reasons.join(", ") + ". Poți continua cu o întrebare nouă." :
      loaded.length === 1 ? "Conversația a fost redeschisă. Este disponibil un schimb." :
        "Conversația a fost redeschisă. Sunt disponibile " + loaded.length + " schimburi.");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = question.trim();
    if (!canAsk || !visibleCatalog || next.length < 2 || pending.current || savingBusy || managingSaved) return;
    const previousAnswer = turns.findLast(turn => turn.reply?.result || turn.reply?.sources.length);
    const presentation = visibleCatalog.operational && aiHelpContextualPresentation(next);
    const needsSemanticSynthesis = !!previousAnswer?.reply?.semanticReceipt &&
      (presentation === "detailed" || presentation === "recommendation");
    if (presentation && !needsSemanticSynthesis) {
      const evidence = previousAnswer && resultEvidence(previousAnswer);
      if (!previousAnswer || contextIncomplete || !evidence || !visibleCatalog.revalidation) {
        setNotice("Nu am un răspuns operațional verificabil de reformulat. Poți cere întâi o analiză actualizată.");
        return;
      }
      const controller = new AbortController();
      pending.current = controller;
      setRevealing(null);
      setPendingWork("presentation");
      setNotice("");
      try {
        const checked = await revalidateAiHelp(token, {
          contextVersion: visibleCatalog.contextVersion, results: [evidence],
        }, controller.signal);
        if (controller.signal.aborted) return;
        if (!checked.visible.includes(evidence.id)) {
          setTurns(items => items.filter(turn => turn.id !== evidence.id));
          setContextIncomplete(true);
          setWithheld(count => count + 1);
          setNotice("Răspunsul a fost ascuns deoarece nu mai poate fi verificat. Poți cere o analiză actualizată.");
          return;
        }
        const base = previousAnswer.format ?? personalization?.preferences ?? aiHelpDefaultPreferences;
        const format: AiHelpAnswerFormat = { ...base, presentation,
          detail: presentation === "detailed" ? "detailed" : presentation === "table" ? "balanced" : "short",
          style: presentation === "simple" ? "conversational" : base.style,
          practicalRecommendations: presentation === "recommendation" || base.practicalRecommendations };
        setTurns(items => items.map(turn => turn.id === evidence.id && turn.reply?.operationalProof === evidence.proof
          ? { ...turn, format } : turn));
        setQuestion("");
        questionToPosition.current = evidence.id;
        setNotice("Am actualizat formatul răspunsului anterior.");
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          clearContext("Sesiunea sau accesul s-a schimbat.");
        } else {
          setCatalog(null);
          setNotice(revalidationUnavailable);
        }
        setRefresh(previous => previous + 1);
      } finally {
        if (pending.current === controller) {
          pending.current = null;
          setPendingWork(null);
        }
      }
      return;
    }
    const id = crypto.randomUUID();
    const controller = new AbortController();
    const previousQuestions = turns.filter(turn => turn.reply && !turn.reply.result && (turn.reply.status === "answered" ||
      turn.reply.status === "clarify" || (turn.reply.status === "guide" && turn.reply.sources.length > 0)))
      .slice(-2).map(turn => turn.question.slice(0, 200));
    const mostRecentTurn = contextIncomplete ? undefined : previousAnswer;
    const mostRecentContext = mostRecentTurn?.reply?.result;
    const operationalContext = visibleCatalog.operational ? mostRecentContext?.filters : undefined;
    const operationalPeriodAsOf = operationalContext ? mostRecentContext?.periodAsOf : undefined;
    const currentSelections = mostRecentTurn?.reply?.operationalSelections ?? [];
    const previousSelections = new Set(operationalContext ? [...turns].reverse().flatMap(turn =>
      (turn.reply?.operationalSelections ?? []).filter(receipt => !currentSelections.includes(receipt))) : []);
    pending.current = controller;
    questionToPosition.current = id;
    setRevealing(null);
    setPendingWork("response");
    setNotice("");
    setQuestion("");
    if (turns.length >= 12) setOmitted(count => count + 1);
    const effective = personalization ? { ...(personalization.preferences ?? aiHelpDefaultPreferences), ...splitAiHelpFormat(next).format } : undefined;
    const format = effective ? { detail: effective.detail, style: effective.style, practicalRecommendations: effective.practicalRecommendations } : undefined;
    setTurns(items => [...items.slice(-11), { id, question: next, format }]);
    try {
      const reply = await askAiHelp(token, {
        requestId: id, contextVersion: visibleCatalog.contextVersion, screen, question: next, previousQuestions,
        ...(visibleCatalog.revalidation ? { revalidation: true as const } : {}),
        ...(visibleCatalog.savedConversations ? { savedConversations: true as const } : {}),
        ...(visibleCatalog.semantic ? { semantic: true as const,
          semanticPrevious: mostRecentTurn?.reply?.semanticReceipt } : {}),
        ...(visibleCatalog.operational ? { operational: true as const,
          ...(operationalContext && mostRecentTurn ? { operationalContext, operationalPreviousQuestion: mostRecentTurn.question.slice(0, 200) } : {}),
          ...(operationalPeriodAsOf ? { operationalPeriodAsOf } : {}),
          ...(visibleCatalog.operationalBasis ? { operationalBasis: mostRecentTurn?.reply?.operationalBasis ?? null } : {}),
          ...(visibleCatalog.operationalSelections ? { operationalSelections: {
            current: currentSelections, previous: [...previousSelections].slice(0, 6),
          } } : {}),
          ...(visibleCatalog.operationalObjectives ? {
            operationalObjective: mostRecentTurn?.reply?.operationalObjective ?? null,
          } : {}),
        } : {}),
      }, controller.signal, !!visibleCatalog.features, !!personalization);
      if (controller.signal.aborted) return;
      if (reply.status === "access_changed") {
        clearContext(reply.text);
        setRefresh(previous => previous + 1);
      } else if (reply.requestId === id) {
        if (reply.result) setContextIncomplete(false);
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
        setPendingWork(null);
      }
    }
  }

  const baselineQuestions = visibleCatalog?.operational?.suggestions?.length ? visibleCatalog.operational.suggestions :
    suggestions.map(guide => guide.title);
  const savedPreferences = personalization?.preferences;
  const lastReply = turns.at(-1)?.reply;
  const selectionHint = canAsk && visibleCatalog?.operationalSelections && lastReply?.result &&
    lastReply.operationalProof && lastReply.operationalSelections?.length && !lastReply.operationalCheckedAt;
  const suggestedQuestions = !savedPreferences ? baselineQuestions : savedPreferences.adaptedSuggestions ? [
      ...(selectionHint ? ["Care dintre acestea sunt blocate?"] : []), ...(personalization?.suggestions ?? baselineQuestions),
    ].slice(0, 4) : aiHelpGeneralGuides.map(guide => guide.title);
  const suggestionList = <div className="ai-help-guides">
    {canAsk ? suggestedQuestions.map(text => <button className="ai-help-suggestion" key={text} type="button"
      onClick={() => { setQuestion(text); input.current?.focus({ preventScroll: true }); }}>{text}</button>) :
      suggestions.map(guide => <details key={guide.id}><summary>{guide.title}</summary>
        <GuideDetails guide={guide} location={location} onNavigate={close} />
      </details>)}
  </div>;

  const expandLabel = expanded ? "Restrânge panoul" : "Extinde panoul";

  return <>
    <button className="ai-help-trigger" type="button" ref={trigger} title="Asistent AI" aria-label="Asistent AI"
      aria-haspopup="dialog" aria-controls={panelId} aria-expanded={open} onClick={() => {
        if (open) close();
        else { setCatalogLoading(true); setOpen(true); }
      }}>
      <span aria-hidden="true">✦</span>{showLabel && <span>Asistent AI</span>}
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
          <button type="button" className="ai-help-icon-button ai-help-close" aria-label="Închide asistentul"
            title="Închide asistentul" onClick={close}><ChatIcon name="close" /></button>
          <h2 ref={title} tabIndex={-1} id={titleId}>Asistent AI</h2>
          {visibleCatalog?.savedConversations && <div ref={setSavedToolbar} />}
          <button type="button" className="ai-help-icon-button ai-help-expand" aria-label={expandLabel} title={expandLabel}
            aria-pressed={expanded} onClick={() => setExpanded(value => !value)}>
            <ChatIcon name={expanded ? "collapse" : "expand"} />
          </button>
        </header>
        <div className="ai-help-transcript">
          {visibleCatalog?.savedConversations && savedToolbar && <AiHelpSavedControls toolbar={savedToolbar}
            token={token} busy={working || !!revealing}
            item={savedItem} turns={turns.map(turn => ({ id: turn.id, capsule: turn.reply?.savedCapsule, label: savedTurnLabel(turn),
              temporary: !!turn.reply?.semanticReceipt }))}
            omitted={omitted} withheld={withheld} onPending={setSavingBusy} onManaging={setManagingSaved}
            identify={() => draftSavedId.current ??= crypto.randomUUID()}
            canReplaceConversation={canReplaceConversation} onNew={newConversation} onOpen={loadSaved}
            onSaved={(item, ids) => {
              setSavedItem(item);
              if (ids) savedTurnIds.current = new Set(ids);
            }}
            onDeleted={id => {
              if (savedItem?.id !== id) return;
              setSavedItem(null);
              savedTurnIds.current = new Set();
              draftSavedId.current = null;
            }}
            onSessionLost={() => { clearContext("Sesiunea sau accesul s-a schimbat."); setRefresh(value => value + 1); }} />}
          <div className="ai-help-content" ref={historyView} role="region" aria-label="Conversație și ghiduri"
            tabIndex={0} onScroll={updateJumpVisibility}>
            <div ref={historyContent}>
              <p className="ai-help-intro">{visibleCatalog?.operational
                ? "Bună! Ce vrei să verificăm? Poți alege o sugestie sau scrie întrebarea ta."
                : "Bună! Cu ce te pot ajuta în Report & Track? Pentru exemple, folosește date fictive."}</p>
              {personalization && <AiHelpPreferencesControls token={token} accountId={accountId} preferences={personalization.preferences}
                onChange={preferences => {
                  preferenceWrites.current++;
                  setCatalog(current => current?.personalization && current.contextVersion === visibleCatalog?.contextVersion
                    ? { ...current, personalization: { ...current.personalization, preferences } } : current);
                }}
                onSessionLost={() => { clearContext("Sesiunea sau accesul s-a schimbat."); setRefresh(value => value + 1); }} />}
              {catalogLoading ? <p role="status">Se verifică accesul…</p> : !canAsk &&
                <p role="status">Răspunsurile AI sunt indisponibile. Poți consulta ghidurile.</p>}
              <details className="ai-help-suggestions" open={!canAsk || !hasConversation}>
                <summary>{canAsk ? "Sugestii" : "Ghiduri sugerate"}</summary>
                {suggestionList}
              </details>
              {visibleCatalog && <details className="ai-help-library">
                <summary>Ghidurile aplicației</summary>
                {visibleCatalog.guides.filter(guide => canAsk || !suggestions.some(item => item.id === guide.id)).map(guide =>
                  <details key={guide.id}><summary>{guide.title}</summary>
                    <GuideDetails guide={guide} location={location} onNavigate={close} />
                  </details>)}
              </details>}
              {visibleCatalog?.features?.copy && <AiHelpCopy conversation
                fragments={turns.flatMap(turn => turn.reply && !turn.reply.result && turn.reply.copyText && turn.id !== revealing
                  ? [turn.reply.copyText] : [])} total={turns.length} />}
              {visibleCatalog && <div className="ai-help-history" role="log" aria-label="Conversație">
                {turns.map(turn => {
                  const isLatest = turn.id === latestId;
                  return <article key={turn.id}>
                    <p className="ai-help-question" ref={isLatest ? latestQuestion : undefined}>{turn.question}</p>
                    {turn.reply?.operationalCheckedAt && turn.reply.result &&
                      <small className="ai-help-saved-date">Analiză din {analysisDate.format(new Date(turn.reply.result.asOf))}</small>}
                    <div className={isLatest ? "ai-help-reply-space" : undefined}>
                      <div ref={isLatest ? latestReply : undefined}>
                        {turn.reply && <AiHelpAnswer reply={turn.reply} revealing={revealing === turn.id}
                          format={turn.format ?? savedPreferences ?? undefined}
                          location={location} onNavigate={close} onComplete={finishReveal} />}
                        {visibleCatalog.features?.copy && turn.reply && !turn.reply.result && turn.reply.copyText &&
                          revealing !== turn.id && <AiHelpCopy fragments={[turn.reply.copyText]} wholeResponse={turn.reply.copyText === turn.reply.text} />}
                        {visibleCatalog.features?.quality && turn.reply?.feedbackId && revealing !== turn.id &&
                          <AiHelpFeedback token={token} answerId={turn.reply.feedbackId} state={turn.feedback}
                            onChange={feedback => setTurns(items => items.map(item =>
                              item.id === turn.id ? { ...item, feedback } : item))} />}
                        {isLatest && working && <p role="status" className="ai-help-progress">
                          {pendingWork === "presentation" ? "Se verifică analiza…" : "Se pregătește răspunsul…"}</p>}
                        {isLatest && notice && <p role="status">{notice}</p>}
                      </div>
                    </div>
                  </article>;
                })}
              </div>}
              {(!visibleCatalog || !hasConversation) && notice && <p role="status">{notice}</p>}
            </div>
          </div>
          {canJumpToEnd && showingConversation && !managingSaved && <button type="button" className="ai-help-jump-end" ref={jumpButton}
            aria-label="Mergi la finalul conversației" title="Mergi la finalul conversației" onClick={jumpToEnd}>
            <span aria-hidden="true">↓</span>
          </button>}
        </div>
        {(canAsk || working) && <form className="ai-help-compose" onSubmit={submit}>
          <label className="sr-only" htmlFor={`${panelId}-question`}>Întrebarea ta</label>
          <textarea ref={input} id={`${panelId}-question`} rows={2} maxLength={600} placeholder="Cu ce te pot ajuta?"
            value={question} disabled={managingSaved} onChange={event => setQuestion(event.target.value)} />
          <div className="ai-help-compose-actions">
            {revealing && <button type="button" ref={showComplete} className="ai-help-icon-button ai-help-show-complete"
              aria-label="Afișează răspunsul complet" title="Afișează răspunsul complet"
              onClick={() => finishReveal(revealing)}><span aria-hidden="true">»</span></button>}
            {working && <button className="ai-help-icon-button ai-help-stop" type="button" aria-label="Oprește așteptarea"
              title="Oprește așteptarea" onClick={cancelWait}><span aria-hidden="true">■</span></button>}
            <button type="submit" className="ai-help-icon-button ai-help-send" aria-label="Trimite" title="Trimite"
              disabled={working || savingBusy || managingSaved || !canAsk || question.trim().length < 2}>
              <ChatIcon name="send" />
            </button>
          </div>
        </form>}
      </>}
    </dialog>
  </>;
}

function AiHelpAnswer({ reply, revealing, format, location, onNavigate, onComplete }: {
  reply: AiHelpReply; revealing: boolean; format?: AiHelpAnswerFormat;
  location: Location; onNavigate(): void; onComplete(id: string): void;
}) {
  const [visible, setVisible] = useState(firstReveal);
  const total = narrativeLength(reply);
  const id = reply.requestId;
  const short = format?.detail === "short" || format?.presentation === "conclusion";
  const lead = short && reply.semanticReceipt ? reply.text.split("\n\n")[0]! :
    short && reply.result?.presentation ? aiHelpShortLead(reply.text, reply.result) : reply.text;
  const leadRest = lead !== reply.text;
  useEffect(() => {
    if (!revealing) return;
    const media = window.matchMedia(reducedMotion);
    const completeIfReduced = () => { if (media.matches) onComplete(id); };
    if (media.matches) {
      completeIfReduced();
      return;
    }
    const remaining = total - firstReveal;
    const duration = Math.min(maxRevealDuration, Math.ceil(remaining / 10) * revealInterval);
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


  // The API has already validated this reply. Only its presentation is incremental.
  const characters = revealing ? visible : undefined;
  const usable = reply.result || reply.status === "answered" || reply.status === "guide" && reply.sources.length > 0;
  const heading = usable && (format?.style === "managerial" ? "Sinteză managerială" : format?.style === "structured" ? "Răspuns structurat" : undefined);
  const explicitAdvice = reply.operationalObjective?.goal === "recommend" || reply.operationalObjective?.goal === "prioritize";
  return <div className="ai-help-answer" aria-busy={revealing || undefined}>
    {heading && <h3 className="ai-help-answer-heading">{heading}</h3>}
    {reply.result?.presentation && !reply.semanticReceipt ? <p className="ai-help-answer-direct">{aiHelpTextPrefix(lead, characters)}</p> :
      <AiHelpMarkdown text={lead} characters={characters} />}
    {leadRest && !revealing && <details className="ai-help-result-details"><summary>Sinteza completă</summary>
      {reply.semanticReceipt ? <AiHelpMarkdown text={reply.text} /> : <p>{reply.text}</p>}
    </details>}
    {reply.result && (!revealing || reply.result.presentation && visible > lead.length) &&
      <AiHelpResult result={reply.result} location={location} onNavigate={onNavigate} format={format} explicitAdvice={explicitAdvice}
        narrativeCharacters={revealing ? visible - lead.length : undefined} />}
    {!revealing && reply.sources.length > 0 && <div className="ai-help-sources" aria-label="Surse">
      {reply.sources.map(guide => <details key={guide.id} open={format?.detail === "detailed" || undefined}><summary>{guide.title}</summary>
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
