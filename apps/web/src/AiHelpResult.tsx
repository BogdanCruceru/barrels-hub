import { aiHelpRoutes, type AiOperationalNarrative, type AiOperationalResult } from "@barrels/contracts";
import { Fragment, type ReactNode } from "react";
import { Link, type Location } from "react-router-dom";
import { appNavigationState } from "./app-navigation";

const headings = /^(#{1,6})\s+(.+)$/;
const numbered = /^\d+[.)]\s+(.+)$/;
const bulleted = /^[-+*]\s+(.+)$/;

function emphasis(value: string) {
  return value.split(/(\*\*[^*\n]+\*\*|__[^_\n]+__)/).map((part, index) =>
    index % 2 ? <strong key={index}>{part.slice(2, -2)}</strong> : part);
}

export function AiHelpMarkdown({ text }: { text: string }) {
  const lines = text.split(/\r?\n/).map(line => line.trim());
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const index = i;
    const line = lines[i++]!;
    if (!line) continue;
    const heading = headings.exec(line);
    if (heading) {
      blocks.push(<h3 key={index}>{emphasis(heading[2]!)}</h3>);
      continue;
    }
    const marker = numbered.test(line) ? numbered : bulleted.test(line) ? bulleted : null;
    if (marker) {
      const items = [line.match(marker)![1]!];
      while (i < lines.length && marker.test(lines[i]!)) items.push(lines[i++]!.match(marker)![1]!);
      const List = marker === numbered ? "ol" : "ul";
      blocks.push(<List key={index}>{items.map((item, position) => <li key={position}>{emphasis(item)}</li>)}</List>);
      continue;
    }
    const paragraph = [line];
    while (i < lines.length && lines[i] && !headings.test(lines[i]!) && !numbered.test(lines[i]!) && !bulleted.test(lines[i]!)) paragraph.push(lines[i++]!);
    blocks.push(<p key={index}>{emphasis(paragraph.join(" "))}</p>);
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

export function AiHelpResult({ result, location, onNavigate }: { result: AiOperationalResult; location: Location; onNavigate(): void }) {
  const facts = new Map(result.facts.map(fact => [fact.id, fact]));
  const prioritized = new Set(result.narrative?.observations ?? []);
  const ordered = [...result.facts.filter(fact => prioritized.has(fact.id)), ...result.facts.filter(fact => !prioritized.has(fact.id))];
  const date = new Intl.DateTimeFormat("ro-RO", { dateStyle: "medium", timeZone: result.timezone });
  const dateAndTime = new Intl.DateTimeFormat("ro-RO", { dateStyle: "short", timeStyle: "short", timeZone: result.timezone });
  const cite = (id: string) => {
    const fact = facts.get(id);
    return fact && <Fragment key={id}>{fact.label} <strong>{valueText(fact)}</strong></Fragment>;
  };
  const labels = [
    result.filters.state && result.filters.state !== "all" ? states[result.filters.state] : null,
    result.filters.withinState ? states[result.filters.withinState] : null,
    result.filters.location, result.filters.division, result.filters.compareWith,
    result.filters.assignee === "me" ? "Atribuite mie" : result.filters.assignee,
    result.filters.requestKind && result.filters.requestKind !== "all" ? displayStatus[result.filters.requestKind] : null,
  ].filter(Boolean);
  const closeOnNavigation = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onNavigate();
  };
  return <section className="ai-help-result">
    <h3>{result.title}</h3>
    <p className="ai-help-result-context">La {dateAndTime.format(new Date(result.asOf))} · {result.timezone}</p>
    {result.periods.length > 0 && <ul className="ai-help-periods">
      {result.periods.map(period => <li key={period.from}><strong>{period.label}</strong>{" "}
        {date.format(new Date(period.from))} – {date.format(new Date(Date.parse(period.until) - 1))}</li>)}
    </ul>}
    {result.locations.length > 0 && <p>Locații {result.locations.join(", ")}</p>}
    {labels.length > 0 && <p>Filtre {labels.join(" · ")}</p>}
    {ordered.length > 0 && <>
      <h4>Fapte verificate</h4>
      <dl className="ai-help-metrics">
        {ordered.slice(0, 6).map(fact => <Metric key={fact.id} fact={fact} />)}
      </dl>
      {ordered.length > 6 && <details>
        <summary>Toți indicatorii</summary>
        <dl className="ai-help-metrics">{ordered.slice(6).map(fact => <Metric key={fact.id} fact={fact} />)}</dl>
      </details>}
    </>}
    {result.tables.map((table, tableIndex) => <div key={table.title} className="ai-help-table" role="region" aria-label={table.title} tabIndex={0}>
      <table>
        <caption>{table.title}</caption>
        <thead><tr>{table.columns.map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
        <tbody>
          {table.rows.length === 0 && <tr><td colSpan={table.columns.length}>Niciun rezultat în selecție.</td></tr>}
          {table.rows.map((row, rowIndex) => <tr key={tableIndex + "-" + rowIndex}>
            {row.cells.map((cell, index) => {
              const column = table.columns[index];
              const translated = (column === "Stare" || column === "Tip") && Object.hasOwn(displayStatus, cell) ? displayStatus[cell] : cell;
              return <td key={index}>
                {index === 0 && row.destination ? <Link to={aiHelpResultDestination(row.destination.route, row.destination.id)}
                  state={appNavigationState(location)} onClick={closeOnNavigation}>{cell}</Link> : translated}
              </td>;
            })}
          </tr>)}
        </tbody>
      </table>
    </div>)}
    {!!result.narrative?.interpretations.length && <>
      <h4>Interpretări</h4>
      <ul>{result.narrative.interpretations.map(item => <li key={item.fact}>{directions[item.direction]}. {cite(item.fact)}.</li>)}</ul>
    </>}
    {!!result.narrative?.recommendations.length && <>
      <h4>Recomandări</h4>
      <ul>{result.narrative.recommendations.map((item, index) => <li key={item.action + index}>
        {actions[item.action]}. {item.facts.map((id, position) => <Fragment key={id}>{position > 0 && " · "}{cite(id)}</Fragment>)}.
      </li>)}</ul>
    </>}
    {result.limits.length > 0 && <details><summary>Definiții și limite</summary>
      <ul>{result.limits.map(limit => <li key={limit}>{limit}</li>)}</ul>
    </details>}
    <h4>Surse</h4>
    <ul className="ai-help-result-sources">{result.sources.map(route => <li key={route}>
      <Link to={aiHelpResultDestination(route)} state={appNavigationState(location)} onClick={closeOnNavigation}>{sourceTitles[route]}</Link>
    </li>)}</ul>
  </section>;
}

function Metric({ fact }: { fact: AiOperationalResult["facts"][number] }) {
  return <div><dt>{fact.label}</dt><dd>{valueText(fact)}
    {fact.sample !== undefined && <small>Eșantion {fact.sample}</small>}
  </dd></div>;
}
