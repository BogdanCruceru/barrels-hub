import type {
  AdminDivisionDto,
  AdminLocationDto,
  TaskReportAssigneeOptionDto,
  TaskReportBlockedFilter,
  TaskReportDateField,
  TaskReportExportQuery,
  TaskReportOverdueFilter,
  TaskReportPreviewDto,
  TaskReportRowDto,
  TaskStatus,
} from "@barrels/contracts";
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { appNavigationState, BackButton } from "./app-navigation";
import {
  ApiError,
  exportTaskReport,
  getTaskReport,
  getTaskReportAssignees,
  listAdminDivisions,
  listAdminLocations,
} from "./api";
import { useAuth } from "./auth";
import { useAiAnalyticsAccess } from "./useAiAnalyticsAccess";
import { AdminRequestReportsPage } from "./AdminRequestReportsPage";
import {
  reportManagerDecisionLabel,
  taskReportStatusLabels as statusLabels,
  taskReportStatusOptions as statusOptions,
} from "./request-labels";
import {
  hasActiveReportFilters,
  reportFilterKey,
  reportInitialMessage,
  reportFilterRequiredMessage,
  reportDirtyMessage,
} from "./report-filter-state";

const PAGE_SIZE = 50;

const dateFieldOptions: Array<{ label: string; value: TaskReportDateField }> = [
  { label: "Data creării", value: "createdAt" },
  { label: "Termen", value: "dueAt" },
  { label: "Data rezolvării", value: "resolvedAt" },
  { label: "Data verificării", value: "verifiedAt" },
  { label: "Data închiderii administrative", value: "adminClosedAt" },
  { label: "Data redeschiderii", value: "reopenedAt" },
];

export interface TaskReportDraftFilters {
  assigneeId: string;
  blocked: TaskReportBlockedFilter;
  codePrefix: string;
  dateField: TaskReportDateField;
  from: string;
  locationIds: string[];
  overdue: TaskReportOverdueFilter;
  responsibleDivisionId: string;
  statuses: TaskStatus[];
  to: string;
}

export function defaultTaskReportFilters(): TaskReportDraftFilters {
  return {
    assigneeId: "",
    blocked: "ALL",
    codePrefix: "",
    dateField: "createdAt",
    from: "",
    locationIds: [],
    overdue: "ALL",
    responsibleDivisionId: "",
    statuses: [],
    to: "",
  };
}

export function normalizeTaskReportFilters(filters: TaskReportDraftFilters): TaskReportExportQuery {
  const codePrefix = filters.codePrefix.trim();
  return {
    blocked: filters.blocked,
    dateField: filters.dateField,
    overdue: filters.overdue,
    ...(filters.assigneeId ? { assigneeId: filters.assigneeId } : {}),
    ...(codePrefix ? { codePrefix } : {}),
    ...(filters.from ? { from: filters.from } : {}),
    ...(filters.locationIds.length ? { locationIds: [...filters.locationIds] } : {}),
    ...(filters.responsibleDivisionId
      ? { responsibleDivisionId: filters.responsibleDivisionId }
      : {}),
    ...(filters.statuses.length ? { statuses: [...filters.statuses] } : {}),
    ...(filters.to ? { to: filters.to } : {}),
  };
}

function previewErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 403) {
    return "Nu ai permisiunea necesară pentru a accesa rapoartele.";
  }
  return "Raportul nu a putut fi încărcat. Încearcă din nou.";
}

function exportErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.stableCode === "report_export_too_large") {
    return "Raportul conține prea multe rezultate pentru un singur export. Restrânge filtrele și încearcă din nou.";
  }
  if (error instanceof ApiError && error.status === 403) {
    return "Nu ai permisiunea necesară pentru a accesa rapoartele.";
  }
  return "Exportul Excel nu a putut fi generat. Încearcă din nou.";
}

function formatRomaniaTimestamp(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ro-RO", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Europe/Bucharest",
  }).format(date);
}

function locationLabel(row: TaskReportRowDto): string {
  if (row.locationCode && row.locationName) return `${row.locationCode} — ${row.locationName}`;
  return row.locationCode ?? row.locationName ?? "Locație indisponibilă";
}

function responsibleDivisionLabel(row: TaskReportRowDto): string {
  if (row.responsibleDivisionId === null) return "Neatribuită";
  if (row.responsibleDivisionCode && row.responsibleDivisionName) {
    return `${row.responsibleDivisionCode} — ${row.responsibleDivisionName}`;
  }
  return "Divizie indisponibilă";
}

function ReportBadges({ row }: { row: TaskReportRowDto }): React.JSX.Element | null {
  if (!row.overdue && !row.blocked) return null;
  return (
    <span className="report-signal-list">
      {row.overdue ? <span className="report-badge overdue">Întârziat</span> : null}
      {row.blocked ? <span className="report-badge blocked">Blocat</span> : null}
    </span>
  );
}

function ReportDetails({ row }: { row: TaskReportRowDto }): React.JSX.Element {
  const managerDecision = reportManagerDecisionLabel(row.managerDecision);
  const fields: Array<[string, string | null]> = [
    ["Cerere sursă", row.sourceRequestCode],
    ["Descriere", row.description],
    ["Văzut", row.seenAt ? formatRomaniaTimestamp(row.seenAt) : null],
    ["Preluat", row.acknowledgedAt ? formatRomaniaTimestamp(row.acknowledgedAt) : null],
    ["Început", row.startedAt ? formatRomaniaTimestamp(row.startedAt) : null],
    ["Motiv blocaj", row.blockReason],
    [
      "Reverificare blocaj",
      row.blockedReviewAt ? formatRomaniaTimestamp(row.blockedReviewAt) : null,
    ],
    ["Rezolvat", row.resolvedAt ? formatRomaniaTimestamp(row.resolvedAt) : null],
    ["Note rezolvare", row.resolutionNotes],
    ["Verificat", row.verifiedAt ? formatRomaniaTimestamp(row.verifiedAt) : null],
    ["Decizie manager", managerDecision],
    ["Închis administrativ", row.adminClosedAt ? formatRomaniaTimestamp(row.adminClosedAt) : null],
    ["Motiv închidere", row.closureReason],
    ["Redeschis", row.reopenedAt ? formatRomaniaTimestamp(row.reopenedAt) : null],
    ["Motiv redeschidere", row.reopenReason],
  ].filter((field): field is [string, string] => Boolean(field[1]));

  return (
    <details className="report-details">
      <summary>Detalii</summary>
      <dl>
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function ReportDesktopTable({ rows }: { rows: TaskReportRowDto[] }): React.JSX.Element {
  return (
    <div className="report-table-wrap">
      <table className="report-table">
        <thead>
          <tr>
            <th>Cod</th>
            <th>Titlu</th>
            <th>Locație</th>
            <th>Status</th>
            <th>Executant</th>
            <th>Creat</th>
            <th>Termen</th>
            <th>Întârziat</th>
            <th>Blocat</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.taskId}>
              <td className="report-code">{row.taskCode}</td>
              <td>
                {row.title}
                <ReportDetails row={row} />
              </td>
              <td className="report-location-cell">
                {locationLabel(row)}
                <dl className="report-row-division">
                  <dt>Divizie responsabilă</dt>
                  <dd>{responsibleDivisionLabel(row)}</dd>
                </dl>
              </td>
              <td>
                <span className={`report-status status-${row.status.toLowerCase()}`}>
                  {statusLabels[row.status]}
                </span>
              </td>
              <td>{row.assigneeName}</td>
              <td>{formatRomaniaTimestamp(row.createdAt)}</td>
              <td>{formatRomaniaTimestamp(row.dueAt)}</td>
              <td>
                {row.overdue ? <span className="report-badge overdue">Întârziat</span> : null}
              </td>
              <td>{row.blocked ? <span className="report-badge blocked">Blocat</span> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ReportMobileCards({ rows }: { rows: TaskReportRowDto[] }): React.JSX.Element {
  return (
    <ul className="report-mobile-cards" aria-label="Rezultate raport pe mobil">
      {rows.map((row) => (
        <li className="report-card" key={row.taskId}>
          <div className="report-card-heading">
            <strong>{row.taskCode}</strong>
            <span className={`report-status status-${row.status.toLowerCase()}`}>
              {statusLabels[row.status]}
            </span>
          </div>
          <h3>{row.title}</h3>
          <dl className="report-card-summary">
            <div>
              <dt>Locație</dt>
              <dd>{locationLabel(row)}</dd>
            </div>
            <div>
              <dt>Divizie responsabilă</dt>
              <dd>{responsibleDivisionLabel(row)}</dd>
            </div>
            <div>
              <dt>Executant</dt>
              <dd>{row.assigneeName}</dd>
            </div>
            <div>
              <dt>Creat</dt>
              <dd>{formatRomaniaTimestamp(row.createdAt)}</dd>
            </div>
            <div>
              <dt>Termen</dt>
              <dd>{formatRomaniaTimestamp(row.dueAt)}</dd>
            </div>
          </dl>
          <ReportBadges row={row} />
          <ReportDetails row={row} />
        </li>
      ))}
    </ul>
  );
}

export function AdminReportsPage(): React.JSX.Element {
  const [params, setParams] = useSearchParams();
  const route = useLocation();
  const aiAccess = useAiAnalyticsAccess();
  const tab = params.get("tab") === "requests" ? "requests" : "tasks";
  function setTab(next: "tasks" | "requests") {
    if (next === tab) return;
    const search = new URLSearchParams(params);
    if (next === "requests") search.set("tab", next);
    else search.delete("tab");
    setParams(search, { replace: next === "tasks" });
  }
  const switcher = (
    <div className="report-tabs" role="tablist" aria-label="Tip raport">
      <button
        type="button"
        role="tab"
        aria-selected={tab === "tasks"}
        onClick={() => setTab("tasks")}
      >
        Taskuri
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={tab === "requests"}
        onClick={() => setTab("requests")}
      >
        Cereri
      </button>
    </div>
  );
  const actions = <div className="report-ai-actions">
    {switcher}
    {aiAccess && <Link className="report-ai-link" to="/admin/ai-analytics" state={appNavigationState(route)}>Statistici AI</Link>}
  </div>;
  return tab === "tasks" ? <TaskReportsContent headerActions={actions} /> : <AdminRequestReportsPage headerActions={actions} />;
}

function TaskReportsContent({ headerActions }: { headerActions: ReactNode }): React.JSX.Element {
  const auth = useAuth();
  const [draft, setDraft] = useState<TaskReportDraftFilters>(defaultTaskReportFilters);
  const [applied, setApplied] = useState<TaskReportDraftFilters | null>(null);
  const [page, setPage] = useState(1);
  const [preview, setPreview] = useState<TaskReportPreviewDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [filterError, setFilterError] = useState("");
  const [exportError, setExportError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [locations, setLocations] = useState<AdminLocationDto[]>([]);
  const [assignees, setAssignees] = useState<TaskReportAssigneeOptionDto[]>([]);
  const [optionError, setOptionError] = useState("");
  const [divisions, setDivisions] = useState<AdminDivisionDto[]>([]);
  const [divisionsLoading, setDivisionsLoading] = useState(true);
  const [divisionError, setDivisionError] = useState("");
  const exportGeneration = useRef(0);
  useEffect(
    () => () => {
      exportGeneration.current += 1;
    },
    [],
  );
  const dirty =
    applied !== null &&
    reportFilterKey(normalizeTaskReportFilters(draft)) !==
      reportFilterKey(normalizeTaskReportFilters(applied));
  const canExport = Boolean(applied && preview && !loading && !previewError && !dirty);

  const authorizedLocations = useMemo(() => {
    const ids = new Set(auth.principal?.locationIds ?? []);
    return locations
      .filter((location) => ids.has(location.id))
      .sort(
        (left, right) =>
          left.code.localeCompare(right.code, "ro") || left.name.localeCompare(right.name, "ro"),
      );
  }, [auth.principal?.locationIds, locations]);

  useEffect(() => {
    if (!auth.token) return;
    let cancelled = false;
    setOptionError("");
    void Promise.all([listAdminLocations(auth.token), getTaskReportAssignees(auth.token)]).then(
      ([nextLocations, nextAssignees]) => {
        if (cancelled) return;
        setLocations(nextLocations);
        setAssignees(nextAssignees);
      },
      () => {
        if (!cancelled) setOptionError("Opțiunile de filtrare nu au putut fi încărcate.");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [auth.token]);

  useEffect(() => {
    let cancelled = false;
    setDivisions([]);
    setDivisionError("");
    setDivisionsLoading(Boolean(auth.token));
    if (!auth.token) return;
    void listAdminDivisions(auth.token).then(
      (nextDivisions) => {
        if (cancelled) return;
        setDivisions(nextDivisions);
        setDivisionsLoading(false);
      },
      () => {
        if (cancelled) return;
        setDivisionError(
          "Catalogul diviziilor nu a putut fi încărcat. Încearcă din nou mai târziu.",
        );
        setDivisionsLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [auth.token]);

  useEffect(() => {
    if (!auth.token || !applied || !hasActiveReportFilters(normalizeTaskReportFilters(applied)))
      return;
    let cancelled = false;
    setLoading(true);
    setPreview(null);
    setPreviewError("");
    void getTaskReport(auth.token, {
      ...normalizeTaskReportFilters(applied),
      page,
      pageSize: PAGE_SIZE,
    }).then(
      (nextPreview) => {
        if (cancelled) return;
        setPreview(nextPreview);
        setLoading(false);
      },
      (error: unknown) => {
        if (cancelled) return;
        setPreviewError(previewErrorMessage(error));
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [applied, auth.token, page]);

  function applyFilters(event: FormEvent): void {
    event.preventDefault();
    if (!hasActiveReportFilters(normalizeTaskReportFilters(draft))) {
      setFilterError(reportFilterRequiredMessage);
      return;
    }
    if (draft.from && draft.to && draft.from > draft.to) {
      setFilterError("Data de început nu poate fi după data de sfârșit.");
      return;
    }
    setFilterError("");
    setExportError("");
    setPreview(null);
    setLoading(true);
    exportGeneration.current += 1;
    setExporting(false);
    setApplied({ ...draft, codePrefix: draft.codePrefix.trim() });
    setPage(1);
  }

  function resetFilters(): void {
    const defaults = defaultTaskReportFilters();
    setFilterError("");
    setDraft(defaults);
    setApplied(null);
    setPreview(null);
    setPreviewError("");
    setExportError("");
    setLoading(false);
    exportGeneration.current += 1;
    setExporting(false);
    setPage(1);
  }

  function toggleLocation(locationId: string): void {
    setDraft((current) => ({
      ...current,
      locationIds: current.locationIds.includes(locationId)
        ? current.locationIds.filter((id) => id !== locationId)
        : [...current.locationIds, locationId],
    }));
  }

  function toggleStatus(status: TaskStatus): void {
    setDraft((current) => ({
      ...current,
      statuses: current.statuses.includes(status)
        ? current.statuses.filter((value) => value !== status)
        : [...current.statuses, status],
    }));
  }

  async function downloadExport(): Promise<void> {
    if (!auth.token || exporting || !canExport || !applied) return;
    const generation = exportGeneration.current;
    setExporting(true);
    setExportError("");
    let objectUrl: string | null = null;
    try {
      const downloaded = await exportTaskReport(auth.token, normalizeTaskReportFilters(applied));
      if (exportGeneration.current !== generation) return;
      objectUrl = URL.createObjectURL(downloaded.blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = downloaded.filename;
      anchor.hidden = true;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
    } catch (error) {
      if (exportGeneration.current === generation) setExportError(exportErrorMessage(error));
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      if (exportGeneration.current === generation) setExporting(false);
    }
  }

  const totalPages = preview ? Math.ceil(preview.total / preview.pageSize) : 0;

  return (
    <section className="admin-page reports-page">
      <div className="admin-heading report-page-heading">
        <div>
          <p className="eyebrow">ADMINISTRARE · RAPORT TASKURI</p>
          <div className="page-title"><BackButton /><h1>Rapoarte</h1></div>
          <p className="muted">
            Filtrează activitatea operațională și exportă rezultatele în Excel.
          </p>
        </div>
        <div className="report-header-actions">{headerActions}</div>
      </div>

      <form className="report-filters" onSubmit={applyFilters}>
        <div className="section-heading">
          <div>
            <p className="eyebrow">FILTRARE</p>
            <h2>Raport taskuri</h2>
          </div>
        </div>

        <div className="report-primary-filters">
          <label>
            Câmp dată
            <select
              aria-label="Câmp dată"
              onChange={(event) =>
                setDraft({ ...draft, dateField: event.target.value as TaskReportDateField })
              }
              value={draft.dateField}
            >
              {dateFieldOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            De la
            <input
              aria-label="De la"
              onChange={(event) => setDraft({ ...draft, from: event.target.value })}
              type="date"
              value={draft.from}
            />
          </label>
          <label>
            Până la
            <input
              aria-label="Până la"
              onChange={(event) => setDraft({ ...draft, to: event.target.value })}
              type="date"
              value={draft.to}
            />
          </label>
        </div>
        <p className="fieldset-help report-timezone-help">
          Perioada este interpretată în fusul orar Europe/Bucharest.
        </p>

        <fieldset className="access-fieldset report-location-fieldset">
          <legend>Locație</legend>
          {authorizedLocations.length ? (
            <div className="choice-grid report-location-grid">
              {authorizedLocations.map((location) => (
                <label className="choice" key={location.id}>
                  <input
                    aria-label={`${location.code} — ${location.name}`}
                    checked={draft.locationIds.includes(location.id)}
                    onChange={() => toggleLocation(location.id)}
                    type="checkbox"
                  />
                  <span>
                    {location.code} — {location.name}
                    {!location.active ? <small>Inactivă</small> : null}
                  </span>
                </label>
              ))}
            </div>
          ) : (
            <p className="fieldset-help">Nu există locații disponibile în aria ta de acces.</p>
          )}
        </fieldset>

        <label className="report-division-filter">
          Divizie responsabilă
          <select
            aria-label="Divizie responsabilă"
            aria-describedby={divisionError ? "report-division-error" : undefined}
            disabled={divisionsLoading}
            onChange={(event) => setDraft({ ...draft, responsibleDivisionId: event.target.value })}
            value={draft.responsibleDivisionId}
          >
            <option value="">Toate</option>
            {divisions.map((division) => (
              <option key={division.id} value={division.id}>
                {division.code} — {division.name}
                {!division.active ? " (Inactivă)" : ""}
              </option>
            ))}
            {draft.responsibleDivisionId &&
            draft.responsibleDivisionId !== "UNASSIGNED" &&
            !divisions.some((division) => division.id === draft.responsibleDivisionId) ? (
              <option disabled value={draft.responsibleDivisionId}>
                Divizie indisponibilă
              </option>
            ) : null}
            <option value="UNASSIGNED">Neatribuită</option>
          </select>
          {divisionError ? (
            <span className="error" id="report-division-error" role="alert">
              {divisionError}
            </span>
          ) : null}
        </label>

        <details className="report-advanced-filters">
          <summary>Filtre avansate</summary>
          <div className="report-advanced-content">
            <fieldset className="access-fieldset">
              <legend>Status</legend>
              <div className="choice-grid report-status-grid">
                {statusOptions.map((option) => (
                  <label className="choice" key={option.value}>
                    <input
                      aria-label={option.label}
                      checked={draft.statuses.includes(option.value)}
                      onChange={() => toggleStatus(option.value)}
                      type="checkbox"
                    />
                    {option.label}
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="report-advanced-grid">
              <label>
                Executant
                <select
                  aria-label="Executant"
                  onChange={(event) => setDraft({ ...draft, assigneeId: event.target.value })}
                  value={draft.assigneeId}
                >
                  <option value="">Toți executanții</option>
                  {assignees.map((assignee) => (
                    <option key={assignee.id} value={assignee.id}>
                      {assignee.name}
                      {assignee.active === false ? " — Inactiv" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Întârziere
                <select
                  aria-label="Întârziere"
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      overdue: event.target.value as TaskReportOverdueFilter,
                    })
                  }
                  value={draft.overdue}
                >
                  <option value="ALL">Toate</option>
                  <option value="OVERDUE">Întârziate</option>
                  <option value="NOT_OVERDUE">Neîntârziate</option>
                </select>
              </label>
              <label>
                Blocaj
                <select
                  aria-label="Blocaj"
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      blocked: event.target.value as TaskReportBlockedFilter,
                    })
                  }
                  value={draft.blocked}
                >
                  <option value="ALL">Toate</option>
                  <option value="BLOCKED">Blocate</option>
                  <option value="NOT_BLOCKED">Neblocate</option>
                </select>
              </label>
              <label>
                Cod task sau cerere
                <input
                  aria-label="Cod task sau cerere"
                  maxLength={80}
                  onChange={(event) => setDraft({ ...draft, codePrefix: event.target.value })}
                  value={draft.codePrefix}
                />
              </label>
            </div>
          </div>
        </details>

        {optionError ? <p className="error">{optionError}</p> : null}
        {filterError ? (
          <p className="error" role="alert">
            {filterError}
          </p>
        ) : null}
        <div className="report-filter-actions">
          <button className="primary compact" disabled={loading} type="submit">
            Aplică filtre
          </button>
          <button className="secondary compact" onClick={resetFilters} type="button">
            Resetează
          </button>
          <button
            className="secondary compact"
            disabled={exporting || !canExport}
            onClick={() => void downloadExport()}
            type="button"
          >
            {exporting ? "Se generează..." : "Exportă Excel"}
          </button>
        </div>
      </form>

      {exportError ? (
        <p className="error" role="alert">
          {exportError}
        </p>
      ) : null}

      <section className="report-results report-results-wide" aria-label="Rezultate raport taskuri">
        {!applied ? (
          <p className="empty" role="status">
            {reportInitialMessage}
          </p>
        ) : null}
        {dirty ? <p role="status">{reportDirtyMessage}</p> : null}
        {preview ? (
          <div className="report-result-heading">
            <strong>Rezultate: {preview.total}</strong>
            <span>
              Generat la {formatRomaniaTimestamp(preview.generatedAt)} · {preview.timezone}
            </span>
          </div>
        ) : null}

        {loading ? <p className="muted report-loading">Se încarcă raportul…</p> : null}
        {previewError ? (
          <div className="report-error-state">
            <p className="error" role="alert">
              {previewError}
            </p>
            <button
              className="secondary compact"
              onClick={() => setApplied((current) => (current ? { ...current } : null))}
              type="button"
            >
              Încearcă din nou
            </button>
          </div>
        ) : null}

        {!loading && !previewError && preview?.items.length === 0 ? (
          <div className="empty">Nu există rezultate pentru filtrele selectate.</div>
        ) : null}

        {preview?.items.length ? (
          <>
            <ReportDesktopTable rows={preview.items} />
            <ReportMobileCards rows={preview.items} />
          </>
        ) : null}

        {preview && preview.total > 0 && totalPages > 0 ? (
          <nav className="report-pagination" aria-label="Paginare raport">
            <button
              className="secondary compact"
              disabled={loading || page <= 1}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              type="button"
            >
              Anterior
            </button>
            <span>
              Pagina {page} din {totalPages}
            </span>
            <button
              className="secondary compact"
              disabled={loading || page >= totalPages}
              onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
              type="button"
            >
              Următor
            </button>
          </nav>
        ) : null}
      </section>
    </section>
  );
}
