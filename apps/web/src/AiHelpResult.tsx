import { aiHelpRoutes, type AiHelpContextualPresentation, type AiHelpPreferences, type AiOperationalNarrative, type AiOperationalResult } from "@barrels/contracts";
import { Fragment, useState, type MouseEvent, type ReactNode } from "react";
import { Link, type Location } from "react-router-dom";
import { appNavigationState } from "./app-navigation";

const headings = /^(#{1,6})\s+(.+)$/;
const numbered = /^\d+[.)]\s+(.+)$/;
const bulleted = /^[-+*]\s+(.+)$/;

export function aiHelpTextPrefix(text: string, characters = Infinity): string {
  if (characters >= text.length) return text;
  if (characters <= 0) return "";
  const prefix = text.slice(0, characters);
  return /\s/u.test(text[characters]!) ? prefix : prefix.replace(/\S+$/u, "");
}

function textReveal(characters = Infinity) {
  let remaining = characters;
  return (text: string) => {
    const visible = aiHelpTextPrefix(text, remaining);
    remaining -= text.length;
    return visible;
  };
}

export function AiHelpMarkdown({ text, characters }: { text: string; characters?: number }) {
  const reveal = textReveal(characters);
  const emphasis = (value: string) => value.split(/(\*\*[^*\n]+\*\*|__[^_\n]+__)/).flatMap((part, index) => {
    const bold = index % 2 === 1;
    const visible = reveal(bold ? part.slice(2, -2) : part);
    return visible ? [bold ? <strong key={index}>{visible}</strong> : visible] : [];
  });
  const lines = text.split(/\r?\n/).flatMap(line => {
    const marked = line.replace(/(^|[ \t])[•◦▪]\s+/gu, (_match, prefix: string) => prefix ? "\n- " : "- ");
    const separated = marked.replace(/:\s+([-*+])\s+((?:.+?)\s+\1\s+\S.*)$/u, (_match, marker: string, items: string) =>
      ":\n" + items.split(marker === "-" ? /\s+-\s+/ : marker === "*" ? /\s+\*\s+/ : /\s+\+\s+/).map(item => "- " + item).join("\n"));
    return separated.split("\n").map(part => part.trim());
  });
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const index = i;
    const line = lines[i++]!;
    if (!line) continue;
    const heading = headings.exec(line);
    if (heading) {
      const visible = emphasis(heading[2]!);
      if (visible.length) blocks.push(<h3 key={index}>{visible}</h3>);
      continue;
    }
    const marker = numbered.test(line) ? numbered : bulleted.test(line) ? bulleted : null;
    if (marker) {
      const items = [line.match(marker)![1]!];
      while (i < lines.length && marker.test(lines[i]!)) items.push(lines[i++]!.match(marker)![1]!);
      const List = marker === numbered ? "ol" : "ul";
      const visible = items.flatMap((item, position) => {
        const rendered = emphasis(item);
        return rendered.length ? [<li key={position}>{rendered}</li>] : [];
      });
      if (visible.length) blocks.push(<List key={index}>{visible}</List>);
      continue;
    }
    const paragraph = [line];
    while (i < lines.length && lines[i] && !headings.test(lines[i]!) && !numbered.test(lines[i]!) && !bulleted.test(lines[i]!)) paragraph.push(lines[i++]!);
    const visible = emphasis(paragraph.join(" "));
    if (visible.length) blocks.push(<p key={index}>{visible}</p>);
  }
  return <div className="ai-help-markdown">{blocks}</div>;
}

const sourceTitles: Record<AiOperationalResult["sources"][number], string> = {
  tasks: "Taskuri", requests: "Cereri", inbox: "Inbox", workload: "Workload", reports: "Rapoarte",
};
const actions: Record<AiOperationalNarrative["recommendations"][number]["action"], string> = {
  review_blocks: "Verifică blocajele și clarifică următorul pas",
  prioritize_deadlines: "Prioritizează lucrările în funcție de termen",
  check_assignments: "Verifică atribuirea și preluarea lucrărilor",
  review_inbox: "Revizuiește acțiunile din Inbox",
  review_pending: "Verifică cererile care sunt încă în lucru",
  review_resolution: "Analizează ce a funcționat la taskurile rezolvate",
};
const directions: Record<AiOperationalNarrative["interpretations"][number]["direction"], string> = {
  increase: "Valoarea a crescut în intervalele comparate",
  decrease: "Valoarea a scăzut în intervalele comparate",
  unchanged: "Valoarea este egală în intervalele comparate",
  insufficient: "Volumul de date nu susține o concluzie de tendință",
};
const states = {
  all: "Toate", outstanding: "Restante", overdue: "Termen depășit", blocked: "Blocate",
  unacknowledged: "Nepreluate", upcoming: "Termene viitoare", unresolved: "Nerezolvate", resolved: "Rezolvate", closed: "Închise",
} as const;
const displayStatus: Record<string, string> = {
  ASSIGNED: "Atribuit", ACKNOWLEDGED: "Preluat", IN_PROGRESS: "În lucru", BLOCKED: "Blocat",
  RESOLVED: "Rezolvat", ADMIN_CLOSED: "Închis administrativ", SUBMITTED: "Trimis",
  IN_REVIEW: "În analiză", AWAITING_TRIAGE: "În așteptarea trierii", APPROVAL_REQUEST: "Aprobare",
  PROBLEM_REPORT: "Sesizare", SUGGESTION: "Sugestie", CLOSED: "Închis", APPROVED: "Aprobat",
  REJECTED: "Respins", VERIFIED: "Verificat", ACCEPTED: "Acceptat", CANCELLED: "Anulat",
  NEW: "Nou", AWAITING_ASSIGNMENT_APPROVAL: "Așteaptă aprobarea atribuirii", TRIAGE: "Triere",
  WAITING: "În așteptare", IMPLEMENTED: "Implementat", REOPENED: "Redeschis",
};
const formatMetric = new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 2 });
const valueText = (fact: AiOperationalResult["facts"][number]) =>
  fact.value === null ? "Indisponibil" : formatMetric.format(fact.value) + (fact.unit === "hours" ? " h" : fact.unit === "percent" ? "%" : "");
const validId = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;

export function aiHelpResultDestination(route: AiOperationalResult["sources"][number], id?: string) {
  const path = aiHelpRoutes[route];
  if (!id || !validId.test(id)) return path;
  switch (route) {
    case "tasks": return path + "?taskId=" + encodeURIComponent(id);
    case "requests":
    case "inbox": return path + "?requestId=" + encodeURIComponent(id);
    default: return path;
  }
}

export type AiHelpAnswerFormat = Pick<AiHelpPreferences, "detail" | "style" | "practicalRecommendations"> & {
  presentation?: AiHelpContextualPresentation;
};

const sentences = new Intl.Segmenter("ro-RO", { granularity: "sentence" });

export function aiHelpShortLead(text: string, result: AiOperationalResult): string {
  const parts = [...sentences.segment(text)].map(item => item.segment.trim());
  let lead = parts[0];
  let inbox = "";
  const count = result.facts.find(fact => fact.id === "attention_tasks")?.value;
  if (result.filters.view === "attention" && !result.filters.group && typeof count === "number" && count > 0) {
    const overlap = count === 1 && result.facts.find(fact => fact.id === "overdue")?.value === 1 &&
      result.facts.find(fact => fact.id === "unacknowledged")?.value === 1;
    lead = overlap ? "Un task este întârziat și nepreluat." : count === 1 ? "Un task necesită atenție." :
      formatMetric.format(count) + " taskuri distincte necesită atenție.";
    const pending = result.facts.find(fact => fact.id === "request_actions")?.value;
    if (pending) inbox = pending === 1 ? "O situație cere atenție în Inbox."
      : formatMetric.format(pending) + " situații cer atenție în Inbox.";
  }
  const essential = parts.slice(1).filter(part => /^(?:Nu am putut|Nu pot|Urgența operațională|Eșantionul)|are termenul cel mai vechi/i.test(part));
  return [lead, inbox, ...essential].filter(Boolean).join(" ") || text;
}

export function AiHelpResult({ result, location, onNavigate, narrativeCharacters, format, explicitAdvice }: {
  result: AiOperationalResult; location: Location; onNavigate(): void; narrativeCharacters?: number;
  format?: AiHelpAnswerFormat; explicitAdvice?: boolean;
}) {
  const presentation = result.presentation;
  const showAdvice = explicitAdvice || format?.practicalRecommendations !== false;
  const short = format?.detail === "short";
  const detailed = format?.detail === "detailed";
  const structured = format?.style === "structured";
  const tableFirst = format?.presentation === "table";
  const conclusionOnly = format?.presentation === "conclusion";
  const adviceFirst = format?.presentation === "recommendation";
  const managerial = format?.style === "managerial";
  const reveal = textReveal(narrativeCharacters);
  const conclusions = (presentation?.conclusions ?? []).map(reveal).filter(text => text.trim());
  const recommendations = (presentation?.recommendations ?? []).filter(item => showAdvice || item.reference).flatMap(item => {
    const text = reveal(item.text);
    return text.trim() ? [{ text: showAdvice ? text : "", reference: text === item.text ? item.reference : undefined }] : [];
  });
  const complete = narrativeCharacters === undefined;
  if (!complete && !conclusions.length && !recommendations.length) return null;

  const facts = new Map(result.facts.map(fact => [fact.id, fact]));
  const prioritized = new Set(presentation?.metrics ?? result.narrative?.observations ?? []);
  const primary = presentation ? presentation.metrics.flatMap(id => facts.get(id) ?? [])
    : [...result.facts.filter(fact => prioritized.has(fact.id)), ...result.facts.filter(fact => !prioritized.has(fact.id))].slice(0, 6);
  const other = result.facts.filter(fact => !primary.some(first => first.id === fact.id));
  const cite = (id: string) => {
    const fact = facts.get(id);
    return fact && <Fragment key={id}>{fact.label} <strong>{valueText(fact)}</strong></Fragment>;
  };
  const tables = presentation?.detail === "point" && result.filters.view !== "attention" &&
      !result.filters.taskOrder && !result.filters.activePastDeadline &&
      (result.filters.group && result.filters.group !== "none" || result.filters.view === "report") ? result.tables.filter(table => table.columns.includes("Grup")) : result.tables;
  const labels = [
    result.filters.state && result.filters.state !== "all" ? states[result.filters.state] : null,
    result.filters.withinState ? states[result.filters.withinState] : null,
    result.filters.location, result.filters.division, result.filters.compareWith,
    result.filters.assignee === "me" ? "Atribuite mie" : result.filters.assignee,
    result.filters.requestKind && result.filters.requestKind !== "all" ? displayStatus[result.filters.requestKind] : null,
  ].filter(Boolean);
  const closeOnNavigation = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onNavigate();
  };
  const secondary = other.length > 0 && (detailed || presentation?.detail !== "point");
  const compact = short || managerial && !detailed;
  const tabular = tables.map((table, index) => <ResultTable key={table.title + index} table={table} location={location}
    onLink={closeOnNavigation} expanded={detailed || compact || tableFirst} />);
  const tableMetrics = result.facts.length > 0 && <div className="ai-help-table" role="region" aria-label="Indicatori" tabIndex={0}><table>
      <caption className="sr-only">Indicatori</caption>
      <thead><tr><th scope="col">Indicator</th><th scope="col">Valoare</th></tr></thead>
      <tbody>{result.facts.map(fact => <tr key={fact.id}>
        <th scope="row">{fact.label}</th><td>{valueText(fact)}{fact.sample !== undefined && <> · Eșantion {fact.sample}</>}</td>
      </tr>)}</tbody>
    </table></div>;
  const evidence = <>
    {primary.length > 0 && <>
      <h4>Indicatori</h4>
      <dl className="ai-help-metrics">{primary.map(fact => <Metric key={fact.id} fact={fact} />)}</dl>
    </>}
    {secondary && <details className="ai-help-result-details" open={detailed || undefined}>
      <summary>Toți indicatorii</summary>
      <dl className="ai-help-metrics">{other.map(fact => <Metric key={fact.id} fact={fact} />)}</dl>
    </details>}
    {!tableFirst && (compact && tabular.length > 0
      ? <details className="ai-help-result-details"><summary>Tabelele analizei</summary>{tabular}</details> : tabular)}
  </>;
  const findings = conclusions.length > 0 && <ul>{conclusions.map((text, index) => <li key={index}>{text}</li>)}</ul>;
  const advice = (items: typeof recommendations) => <ol>{items.map((item, index) => <li key={index}>
    {item.text}
    {item.reference && <Link className="ai-help-recommendation-link"
      to={aiHelpResultDestination(item.reference.destination.route, item.reference.destination.id)}
      state={appNavigationState(location)} onClick={closeOnNavigation}>{item.reference.label}</Link>}
  </li>)}</ol>;
  return <section className="ai-help-result" aria-label={result.title}>
    {complete && tableFirst && <>{tabular}{tableMetrics}{!tableMetrics && !tabular.length && <p>Analiza nu are date tabulare.</p>}</>}
    {complete && structured && !conclusionOnly && !adviceFirst && !tableFirst && evidence}
    {!!findings && (short ? <details className="ai-help-result-details"><summary>Explicația concluziei</summary>{findings}</details> : <>
      <h4>{managerial ? "Contextul deciziei" : "Concluzii"}</h4>
      {findings}
    </>)}
    {complete && !presentation && !!result.narrative?.interpretations.length && <>
      <h4>Interpretări</h4>
      <ul>{result.narrative.interpretations.map(item => <li key={item.fact}>{directions[item.direction]}. {cite(item.fact)}.</li>)}</ul>
    </>}
    {complete && adviceFirst && !recommendations.length && <p>Analiza anterioară nu susține o recomandare punctuală.</p>}
    {!!recommendations.length && (conclusionOnly ? <details className="ai-help-result-details">
      <summary>{showAdvice ? "Recomandări" : "Elemente sursă"}</summary>{advice(recommendations)}
    </details> : <>
      <h4>{showAdvice ? short ? "Ce poți face acum" : "Recomandări" : "Elemente sursă"}</h4>
      {advice(short ? recommendations.slice(0, 1) : recommendations)}
      {short && recommendations.length > 1 && <details className="ai-help-result-details"><summary>Alte recomandări și surse</summary>
        {advice(recommendations.slice(1))}
      </details>}
    </>)}
    {complete && showAdvice && !presentation && !!result.narrative?.recommendations.length && <>
      <h4>Recomandări</h4>
      <ol>{result.narrative.recommendations.map((item, index) => <li key={item.action + index}>
        {actions[item.action]}. {item.facts.map((id, position) => <Fragment key={id}>{position > 0 && " · "}{cite(id)}</Fragment>)}.
      </li>)}</ol>
    </>}
    {complete && <>
      {conclusionOnly ? <details className="ai-help-result-details"><summary>Datele analizei</summary>{evidence}</details>
        : !tableFirst && (!structured || adviceFirst) && evidence}
      <h4>Surse</h4>
      <ul className="ai-help-result-sources">{result.sources.map(route => <li key={route}>
        <Link to={aiHelpResultDestination(route)} state={appNavigationState(location)} onClick={closeOnNavigation}>{sourceTitles[route]}</Link>
      </li>)}</ul>
      {short && result.limits.length > 0 && <>
        <h4>Limite</h4>
        <ul>{result.limits.map(limit => <li key={limit}>{limit}</li>)}</ul>
      </>}
      <details className="ai-help-result-details" open={detailed || undefined}>
        <summary>{short ? "Perioadă și definiții" : "Perioadă, definiții și limite"}</summary>
        <ResultScope result={result} labels={labels.filter((label): label is string => !!label)} showLimits={!short} />
      </details>
    </>}
  </section>;
}

function ResultScope({ result, labels, showLimits }: { result: AiOperationalResult; labels: readonly string[]; showLimits: boolean }) {
  const date = new Intl.DateTimeFormat("ro-RO", { dateStyle: "medium", timeZone: result.timezone });
  const dateAndTime = new Intl.DateTimeFormat("ro-RO", { dateStyle: "short", timeStyle: "short", timeZone: result.timezone });
  return <>
    <p className="ai-help-result-context">Consultat la {dateAndTime.format(new Date(result.asOf))} · {result.timezone}</p>
    {result.periods.length > 0 && <ul className="ai-help-periods">
      {result.periods.map(period => <li key={period.from}><strong>{period.label}</strong>{" "}
        {date.format(new Date(period.from))} – {date.format(new Date(Date.parse(period.until) - 1))}
        {period.observedUntil && <> · date până la {dateAndTime.format(new Date(period.observedUntil))}</>}</li>)}
    </ul>}
    {result.locations.length > 0 && <p>Locații {result.locations.join(", ")}</p>}
    {labels.length > 0 && <p>Filtre {labels.join(" · ")}</p>}
    {showLimits && result.limits.length > 0 && <ul>{result.limits.map(limit => <li key={limit}>{limit}</li>)}</ul>}
  </>;
}

function ResultTable({ table, location, onLink, expanded }: {
  table: AiOperationalResult["tables"][number]; location: Location; onLink(event: MouseEvent<HTMLAnchorElement>): void; expanded: boolean;
}) {
  const selectedColumn = table.columns.indexOf("Perioada selectată");
  const numericColumn = selectedColumn < 0 && table.columns.includes("Grup") ? table.columns.indexOf("Total") : selectedColumn;
  const [showZeros, setShowZeros] = useState(false);
  const nonzero = table.rows.filter(row => numericColumn < 0 || !row.cells.slice(numericColumn).every(cell => cell === "0"));
  const rows = showZeros ? table.rows : nonzero;
  const hidden = table.rows.length - nonzero.length;
  const hiddenRows = hidden === 1 ? "1 rând cu zero" : hidden + " rânduri cu zero";
  return <details className="ai-help-result-details" open={expanded || undefined}>
    <summary>{table.title}</summary>
    <div className="ai-help-table" role="region" aria-label={table.title} tabIndex={0}>
      <table>
        <caption className="sr-only">{table.title}</caption>
        <thead><tr>{table.columns.map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={table.columns.length}>{hidden ? "Toate valorile din tabel sunt zero." : "Niciun rezultat în selecție."}</td></tr>}
          {rows.map((row, rowIndex) => <tr key={rowIndex}>
            {row.cells.map((cell, index) => {
              const column = table.columns[index];
              const translated = (column === "Stare" || column === "Tip") && Object.hasOwn(displayStatus, cell) ? displayStatus[cell] : cell;
              return <td key={index}>
                {index === 0 && row.destination ? <Link to={aiHelpResultDestination(row.destination.route, row.destination.id)}
                  state={appNavigationState(location)} onClick={onLink}>{cell}</Link> : translated}
              </td>;
            })}
          </tr>)}
        </tbody>
      </table>
    </div>
    {hidden > 0 && <button className="ai-help-table-controls" type="button" aria-pressed={showZeros}
      onClick={() => setShowZeros(value => !value)}>{showZeros ? "Ascunde rândurile cu zero" : "Arată distribuția completă (" + hiddenRows + ")"}</button>}
  </details>;
}

function Metric({ fact }: { fact: AiOperationalResult["facts"][number] }) {
  return <div><dt>{fact.label}</dt><dd>{valueText(fact)}
    {fact.sample !== undefined && <small>Eșantion {fact.sample}</small>}
  </dd></div>;
}
