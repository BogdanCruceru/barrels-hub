import type {
  AdminDivisionDto,
  AdminLocationDto,
  RequestReportExportQuery,
  RequestReportPage,
  RequestReportRow,
  RequestReporterOption,
} from "@barrels/contracts";
import {
  requestReportExportQuerySchema,
  requestReportFulfillmentStates,
  workRequestStatuses,
} from "@barrels/contracts";
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { BackButton } from "./app-navigation";
import {
  ApiError,
  exportRequestReport,
  getRequestReport,
  getRequestReporters,
  listAdminDivisions,
  listAdminLocations,
} from "./api";
import { useAuth } from "./auth";
import {
  reportManagerDecisionLabel,
  requestKindLabels,
  requestStatusLabels,
  taskReportStatusLabels,
} from "./request-labels";
import {
  hasActiveReportFilters,
  reportFilterKey,
  reportInitialMessage,
  reportFilterRequiredMessage,
  reportDirtyMessage,
} from "./report-filter-state";

const defaults = (): RequestReportExportQuery => ({
  requestType: "ALL",
  requestStatus: "ALL",
  approvalLinkage: "ALL",
  approvalAuthorityType: "ALL",
  fulfillmentState: "ALL",
});
const types = {
  ALL: "Toate",
  ...requestKindLabels,
};
export const fulfillmentLabels = {
  NONE: "Fără fulfillment",
  NOT_CREATED: "Task necreat",
  IN_PROGRESS: "În lucru",
  AWAITING_VERIFICATION: "Așteaptă verificarea",
  VERIFIED_COMPLETE: "Finalizat și verificat",
  ADMIN_CLOSED: "Închis administrativ",
};
const time = (value: string) =>
  new Date(value).toLocaleString("ro-RO", { timeZone: "Europe/Bucharest" });
const catalogLabel = (code: string | null, name: string | null) =>
  [code, name].filter(Boolean).join(" — ");
function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return "Nu ai permisiunea necesară pentru acest raport.";
    if (error.status === 400) return "Filtrele raportului nu sunt valide.";
    if (error.status === 422)
      return "Exportul depășește 10.000 de rânduri. Restrânge filtrele aplicate.";
  }
  return "Raportul nu a putut fi încărcat. Încearcă din nou.";
}
function context(r: RequestReportRow): string {
  if (r.type === "PROBLEM_REPORT")
    return r.assignedTaskId
      ? `${r.assignedTaskCode ?? "Task"} · ${catalogLabel(r.assignedTaskResponsibleDivisionCode, r.assignedTaskResponsibleDivisionName) || "Neatribuită"}`
      : "Fără Task atribuit";
  if (r.type === "SUGGESTION") return "Sugestie";
  return r.linked
    ? `${r.sourceTaskCode ?? "Task părinte"} · ${r.approvalAuthorityType === "DIVISION" ? "Divizie" : r.approvalAuthorityType === "EXECUTIVE" ? "Executive" : ""}`
    : "Independentă";
}
function Details({ row: r }: { row: RequestReportRow }) {
  const fields: Array<[string, string | null]> = [
    ["Descriere", r.description],
    ["Task atribuit", r.assignedTaskCode],
    [
      "Status Task atribuit",
      r.assignedTaskStatus ? taskReportStatusLabels[r.assignedTaskStatus] : null,
    ],
    ["Executant curent", r.assignedTaskAssigneeName],
    ["Task creat la", r.assignedTaskCreatedAt ? time(r.assignedTaskCreatedAt) : null],
    [
      "Status propunere",
      r.assignmentProposalStatus === "APPROVED" || r.assignmentProposalStatus === "REJECTED"
        ? requestStatusLabels[r.assignmentProposalStatus]
        : r.assignmentProposalStatus,
    ],
    [
      "Divizie Task părinte",
      r.sourceTaskId
        ? catalogLabel(r.sourceTaskResponsibleDivisionCode, r.sourceTaskResponsibleDivisionName) ||
          "Neatribuită"
        : null,
    ],
    ["Divizie aprobare", catalogLabel(r.approvalDivisionCode, r.approvalDivisionName)],
    ["Ce trebuie aprobat", r.requestedDecision],
    ["Decizie", r.decision ? requestStatusLabels[r.decision] : null],
    ["Decis de", r.decisionActorName],
    ["Decis la", r.decisionAt ? time(r.decisionAt) : null],
    ["Motiv decizie", r.decisionReason],
    ["Divizie fulfillment", catalogLabel(r.fulfillmentDivisionCode, r.fulfillmentDivisionName)],
    ["Task fulfillment", r.fulfillmentTaskCode],
    [
      "Status Task fulfillment",
      r.fulfillmentTaskStatus ? taskReportStatusLabels[r.fulfillmentTaskStatus] : null,
    ],
    ["Decizie manager fulfillment", reportManagerDecisionLabel(r.fulfillmentTaskManagerDecision)],
    ["Stare fulfillment", r.fulfillmentState ? fulfillmentLabels[r.fulfillmentState] : null],
    [
      "Blochează finalizarea",
      r.blocksCompletion === null ? null : r.blocksCompletion ? "Da" : "Nu",
    ],
    ["Înlocuiește aprobarea", r.supersedesApprovalCode],
    ["Înlocuită de", r.supersededByApprovalCode],
    ["Beneficiu estimat", r.expectedBenefit],
  ];
  return (
    <details>
      <summary>Detalii {r.code}</summary>
      <dl className="request-report-details">
        {fields
          .filter(([, value]) => Boolean(value))
          .map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
    </details>
  );
}

export function AdminRequestReportsPage({ headerActions }: { headerActions: ReactNode }) {
  const auth = useAuth();
  const [draft, setDraft] = useState(defaults);
  const [applied, setApplied] = useState<RequestReportExportQuery | null>(null);
  const [page, setPage] = useState(1);
  const [report, setReport] = useState<RequestReportPage | null>(null);
  const [locations, setLocations] = useState<AdminLocationDto[]>([]);
  const [divisions, setDivisions] = useState<AdminDivisionDto[]>([]);
  const [reporters, setReporters] = useState<RequestReporterOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [filterError, setFilterError] = useState("");
  const [optionError, setOptionError] = useState("");
  const [reporterError, setReporterError] = useState("");
  const [exportError, setExportError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [retry, setRetry] = useState(0);
  // Retry is part of the load identity, not a report filter or an HTTP parameter.
  const loadContext = useMemo(() => ({ token: auth.token, retry }), [auth.token, retry]);
  const exportGeneration = useRef(0);
  const dirty = applied !== null && reportFilterKey(draft) !== reportFilterKey(applied);
  const canExport = Boolean(applied && report && !loading && !error && !dirty);
  useEffect(() => {
    exportGeneration.current += 1;
    setExporting(false);
    if (!auth.token) setExportError("");
    return () => {
      exportGeneration.current += 1;
    };
  }, [auth.token]);
  useEffect(() => {
    let cancelled = false;
    setLocations([]);
    setDivisions([]);
    setOptionError("");
    if (loadContext.token)
      void Promise.all([
        listAdminLocations(loadContext.token),
        listAdminDivisions(loadContext.token),
      ]).then(
        ([l, d]) => {
          if (!cancelled) {
            setLocations(l);
            setDivisions(d);
          }
        },
        () => {
          if (!cancelled) setOptionError("Opțiunile de catalog nu au putut fi încărcate.");
        },
      );
    return () => {
      cancelled = true;
    };
  }, [loadContext]);
  useEffect(() => {
    let cancelled = false;
    setReporters([]);
    setReporterError("");
    if (loadContext.token)
      void getRequestReporters(loadContext.token, { locationIds: draft.locationIds }).then(
        (rows) => {
          if (!cancelled) setReporters(rows);
        },
        () => {
          if (!cancelled) setReporterError("Lista reporterilor nu a putut fi încărcată.");
        },
      );
    return () => {
      cancelled = true;
    };
  }, [loadContext, draft.locationIds]);
  useEffect(() => {
    let cancelled = false;
    setReport(null);
    setError("");
    setLoading(true);
    if (!loadContext.token || !applied || !hasActiveReportFilters(applied)) {
      setLoading(false);
      return;
    }
    void getRequestReport(loadContext.token, { ...applied, page, pageSize: 50 }).then(
      (data) => {
        if (!cancelled) {
          setReport(data);
          setLoading(false);
        }
      },
      (err: unknown) => {
        if (!cancelled) {
          setError(errorMessage(err));
          setLoading(false);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [loadContext, applied, page]);

  function field<K extends keyof RequestReportExportQuery>(
    key: K,
    value: RequestReportExportQuery[K],
  ) {
    setDraft((old) => ({ ...old, [key]: value }));
  }
  function changeType(value: RequestReportExportQuery["requestType"]) {
    setDraft((old) => ({
      ...old,
      requestType: value,
      approvalLinkage: "ALL",
      approvalAuthorityType: "ALL",
      sourceTaskCode: undefined,
      approvalDivisionId: undefined,
      fulfillmentDivisionId: undefined,
      fulfillmentState: "ALL",
    }));
  }
  function toggleLocation(locationId: string) {
    setDraft((old) => {
      const selected = old.locationIds ?? [];
      const locationIds = selected.includes(locationId)
        ? selected.filter((id) => id !== locationId)
        : [...selected, locationId];
      return {
        ...old,
        locationIds: locationIds.length ? locationIds : undefined,
        reporterId: undefined,
      };
    });
  }
  function changeLinkage(value: RequestReportExportQuery["approvalLinkage"]) {
    setDraft((old) => ({
      ...old,
      approvalLinkage: value,
      approvalAuthorityType: "ALL",
      sourceTaskCode: undefined,
      approvalDivisionId: undefined,
      fulfillmentDivisionId: undefined,
      fulfillmentState: "ALL",
    }));
  }
  function apply(event: FormEvent) {
    event.preventDefault();
    if (!hasActiveReportFilters(draft)) {
      setFilterError(reportFilterRequiredMessage);
      return;
    }
    // Query schemas accept wire-format locations; keep one authoritative validation contract.
    const parsed = requestReportExportQuerySchema.safeParse({
      ...draft,
      locationIds: draft.locationIds?.length ? draft.locationIds.join(",") : undefined,
    });
    if (!parsed.success) {
      setFilterError("Filtre incompatibile sau interval de date invalid.");
      return;
    }
    setFilterError("");
    setExportError("");
    setReport(null);
    setLoading(true);
    exportGeneration.current += 1;
    setExporting(false);
    setPage(1);
    setApplied(parsed.data);
  }
  function reset() {
    setDraft(defaults());
    setApplied(null);
    setPage(1);
    setReport(null);
    setLoading(false);
    setFilterError("");
    setError("");
    setExportError("");
    exportGeneration.current += 1;
    setExporting(false);
  }
  async function download() {
    if (!auth.token || exporting || !canExport || !applied) return;
    const generation = exportGeneration.current;
    setExporting(true);
    setExportError("");
    let url: string | undefined;
    try {
      const file = await exportRequestReport(auth.token, applied);
      if (exportGeneration.current !== generation) return;
      url = URL.createObjectURL(file.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.filename;
      a.hidden = true;
      document.body.append(a);
      a.click();
      a.remove();
    } catch (err) {
      if (exportGeneration.current === generation)
        setExportError(`Export eșuat. ${errorMessage(err)}`);
    } finally {
      if (url) URL.revokeObjectURL(url);
      if (exportGeneration.current === generation) setExporting(false);
    }
  }
  const linked = draft.requestType === "APPROVAL_REQUEST" && draft.approvalLinkage === "LINKED";
  const authorizedLocations = locations
    .filter((l) => auth.principal?.locationIds.includes(l.id))
    .sort((a, b) => a.code.localeCompare(b.code) || a.name.localeCompare(b.name));
  const divisionOptions = divisions.map((d) => (
    <option key={d.id} value={d.id}>
      {d.code} — {d.name}
      {d.active ? "" : " (inactivă)"}
    </option>
  ));
  return (
    <section className="admin-page reports-page request-reports-page">
      <div className="admin-heading report-page-heading">
        <div>
          <p className="eyebrow">ADMINISTRARE · RAPORT CERERI</p>
          <div className="page-title"><BackButton /><h1>Rapoarte</h1></div>
          <p className="muted">
            Starea curentă și deciziile istorice persistate. Toate reviziile sunt incluse.
          </p>
        </div>
        <div className="report-header-actions">{headerActions}</div>
      </div>
      <form className="report-filters" onSubmit={apply}>
        <div className="section-heading">
          <div>
            <p className="eyebrow">FILTRARE</p>
            <h2>Raport cereri</h2>
          </div>
        </div>
        <div className="report-primary-filters">
          <label>
            Creat de la
            <input
              type="date"
              value={draft.createdFrom ?? ""}
              onChange={(e) => field("createdFrom", e.target.value || undefined)}
            />
          </label>
          <label>
            Creat până la
            <input
              type="date"
              value={draft.createdTo ?? ""}
              onChange={(e) => field("createdTo", e.target.value || undefined)}
            />
          </label>
        </div>
        <p className="fieldset-help report-timezone-help">
          Perioada este interpretată în fusul orar Europe/Bucharest.
        </p>
        <fieldset className="access-fieldset report-location-fieldset">
          <legend>Locații</legend>
          {authorizedLocations.length ? (
            <div className="choice-grid report-location-grid">
              {authorizedLocations.map((l) => (
                <label className="choice" key={l.id}>
                  <input
                    aria-label={`${l.code} — ${l.name}`}
                    type="checkbox"
                    checked={draft.locationIds?.includes(l.id) ?? false}
                    onChange={() => toggleLocation(l.id)}
                  />
                  <span>
                    {l.code} — {l.name}
                    {!l.active ? <small>Inactivă</small> : null}
                  </span>
                </label>
              ))}
            </div>
          ) : (
            <p className="fieldset-help">Nu există locații disponibile în aria ta de acces.</p>
          )}
          <p className="fieldset-help">Fără selecție: toate locațiile autorizate</p>
        </fieldset>
        <div className="report-primary-filters">
          <label>
            Tip
            <select
              value={draft.requestType}
              onChange={(e) =>
                changeType(e.target.value as RequestReportExportQuery["requestType"])
              }
            >
              {Object.entries(types).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Status cerere
            <select
              value={draft.requestStatus}
              onChange={(e) =>
                field("requestStatus", e.target.value as RequestReportExportQuery["requestStatus"])
              }
            >
              <option value="ALL">Toate</option>
              {workRequestStatuses.map((s) => (
                <option key={s} value={s}>
                  {requestStatusLabels[s]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Raportat de
            <select
              value={draft.reporterId ?? ""}
              onChange={(e) => field("reporterId", e.target.value || undefined)}
            >
              <option value="">Toți</option>
              {reporters.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.displayName}
                </option>
              ))}
            </select>
          </label>
          {draft.requestType === "APPROVAL_REQUEST" && (
            <label>
              Legătură aprobare
              <select
                value={draft.approvalLinkage}
                onChange={(e) =>
                  changeLinkage(e.target.value as RequestReportExportQuery["approvalLinkage"])
                }
              >
                <option value="ALL">Toate</option>
                <option value="INDEPENDENT">Independente</option>
                <option value="LINKED">Legate de Task</option>
              </select>
            </label>
          )}
        </div>
        {linked && (
          <fieldset className="access-fieldset report-advanced-grid">
            <legend>Filtre aprobări legate de Task</legend>
            <label>
              Cod Task părinte (exact)
              <input
                value={draft.sourceTaskCode ?? ""}
                onChange={(e) => field("sourceTaskCode", e.target.value || undefined)}
              />
            </label>
            <label>
              Autoritate aprobare
              <select
                value={draft.approvalAuthorityType}
                onChange={(e) =>
                  setDraft((old) => ({
                    ...old,
                    approvalAuthorityType: e.target
                      .value as RequestReportExportQuery["approvalAuthorityType"],
                    approvalDivisionId: undefined,
                  }))
                }
              >
                <option value="ALL">Toate</option>
                <option value="EXECUTIVE">Executive</option>
                <option value="DIVISION">Divizie</option>
              </select>
            </label>
            <label>
              Divizie aprobare
              <select
                disabled={draft.approvalAuthorityType === "EXECUTIVE"}
                value={draft.approvalDivisionId ?? ""}
                onChange={(e) => field("approvalDivisionId", e.target.value || undefined)}
              >
                <option value="">Toate</option>
                {divisionOptions}
              </select>
            </label>
            <label>
              Divizie fulfillment
              <select
                disabled={draft.fulfillmentState === "NONE"}
                value={draft.fulfillmentDivisionId ?? ""}
                onChange={(e) => field("fulfillmentDivisionId", e.target.value || undefined)}
              >
                <option value="">Toate</option>
                {divisionOptions}
              </select>
            </label>
            <label>
              Stare fulfillment
              <select
                value={draft.fulfillmentState}
                onChange={(e) =>
                  setDraft((old) => ({
                    ...old,
                    fulfillmentState: e.target
                      .value as RequestReportExportQuery["fulfillmentState"],
                    fulfillmentDivisionId:
                      e.target.value === "NONE" ? undefined : old.fulfillmentDivisionId,
                  }))
                }
              >
                <option value="ALL">Toate</option>
                {requestReportFulfillmentStates.map((s) => (
                  <option key={s} value={s}>
                    {fulfillmentLabels[s]}
                  </option>
                ))}
              </select>
            </label>
          </fieldset>
        )}
        <div className="report-filter-actions">
          <button className="primary compact" type="submit">
            Aplică filtre
          </button>
          <button className="secondary compact" type="button" onClick={reset}>
            Resetează
          </button>
          <button
            className="secondary compact"
            type="button"
            disabled={exporting || !canExport}
            onClick={() => void download()}
          >
            {exporting ? "Se generează..." : "Exportă Excel"}
          </button>
        </div>
        {filterError && <p role="alert">{filterError}</p>}
      </form>
      {(optionError || reporterError) && (
        <p role="alert">
          {optionError} {reporterError}
        </p>
      )}
      {exportError && <p role="alert">{exportError}</p>}
      {!applied && (
        <p className="empty" role="status">
          {reportInitialMessage}
        </p>
      )}
      {dirty && <p role="status">{reportDirtyMessage}</p>}
      {loading && <p role="status">Se încarcă raportul de cereri...</p>}
      {error && <p role="alert">{error}</p>}
      {(error || optionError || reporterError) && (
        <button className="secondary compact" type="button" onClick={() => setRetry((n) => n + 1)}>
          Reîncearcă
        </button>
      )}
      {report && (
        <>
          <div className="report-result-heading">
            <strong>Rezultate: {report.total}</strong>
            <span>
              Generat la {time(report.generatedAt)} · {report.timezone}
            </span>
          </div>
          {report.items.length === 0 ? (
            <p>Nu există rezultate pentru filtrele selectate.</p>
          ) : (
            <>
              <div className="report-table-wrap">
                <table className="report-table">
                  <thead>
                    <tr>
                      {[
                        "Cod",
                        "Tip",
                        "Status",
                        "Locație",
                        "Titlu",
                        "Reporter",
                        "Creat",
                        "Context",
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.items.map((r) => (
                      <tr key={r.id}>
                        <td>{r.code}</td>
                        <td>{types[r.type]}</td>
                        <td>{requestStatusLabels[r.status]}</td>
                        <td>{catalogLabel(r.locationCode, r.locationName)}</td>
                        <td>{r.title}</td>
                        <td>{r.reporterName ?? "—"}</td>
                        <td>{time(r.createdAt)}</td>
                        <td>
                          {context(r)}
                          <Details row={r} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="report-mobile-cards" aria-label="Cereri pe mobil">
                {report.items.map((r) => (
                  <li className="report-card" key={r.id}>
                    <strong>
                      {r.code} · {types[r.type]} · {requestStatusLabels[r.status]}
                    </strong>
                    <h3>{r.title}</h3>
                    <p>{catalogLabel(r.locationCode, r.locationName)}</p>
                    <p>
                      {r.reporterName ?? "—"} · {time(r.createdAt)}
                    </p>
                    <p>{context(r)}</p>
                    <Details row={r} />
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="report-pagination">
            <button
              className="secondary compact"
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Pagina anterioară
            </button>
            <span>
              Pagina {page} din {Math.max(1, Math.ceil(report.total / 50))}
            </span>
            <button
              className="secondary compact"
              type="button"
              disabled={page * 50 >= report.total}
              onClick={() => setPage((p) => p + 1)}
            >
              Pagina următoare
            </button>
          </div>
        </>
      )}
    </section>
  );
}
