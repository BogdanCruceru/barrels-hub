import type {
  CreateWorkRequestInput,
  DirectoryUserDto,
  ProblemAssignmentOptionsDto,
  TaskAssignmentAssigneeOptionDto,
  TaskAssignmentDivisionOptionDto,
  WorkRequestDto,
  WorkRequestKind,
} from "@barrels/contracts";
import { type FormEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useShareHandoff } from "./share-target/ShareHandoff";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { BackButton } from "./app-navigation";
import {
  ApiError,
  canWriteProblemTriage,
  checkReleaseCompatibility,
  createRequest,
  getReleaseCompatibility,
  listAssignableUsers,
  listRequestAssignmentDivisionOptions as listAssignmentDivisionOptions,
  listRequestAssignmentEligibleAssignees as listAssignmentEligibleAssignees,
  listRequestManagementLocations,
  listLocations,
  listProblemAssignmentAssignees,
  listProblemAssignmentOptions,
  listReportDivisions,
  subscribeReleaseCompatibility,
  supportsProblemAssignment,
} from "./api";
import {
  type InitialRequestPhotoStatus,
  InitialRequestPhotoUploader,
} from "./attachments/InitialRequestPhotoUploader";
import { useAuth } from "./auth";
import { PwaUpdateBlocked } from "./pwa-update-safety";
import { SetupGuidance } from "./SetupGuidance";
import { TaskDeadlinePicker } from "./TaskDeadlinePicker";
import { useSessionRequestGuard } from "./useSessionRequestGuard";

interface LocationOption {
  id: string;
  name: string;
}

export function locationLoadMessage(
  loading: boolean,
  error: string,
  locationCount: number,
): string | undefined {
  if (loading) return "Se încarcă locațiile…";
  if (error) return error;
  if (locationCount === 0) return "Nu există locații disponibile.";
  return undefined;
}

const labels: Record<WorkRequestKind, string> = {
  APPROVAL_REQUEST: "Solicită o aprobare",
  PROBLEM_REPORT: "Raportează o problemă",
  SUGGESTION: "Trimite o sugestie",
};

const emptyPhotoStatus: InitialRequestPhotoStatus = {
  failed: 0,
  pending: 0,
  retryable: 0,
  selected: 0,
  succeeded: 0,
};

const divisionOptionsLoadError =
  "Diviziile disponibile nu au putut fi încărcate. Încearcă din nou.";
const eligibleAssigneesLoadError =
  "Executanții eligibili nu au putut fi încărcați. Încearcă din nou.";
const assigneeUnavailableError =
  "Executantul selectat nu mai este eligibil pentru această divizie. Reîncarcă lista și alege din nou.";
const divisionUnavailableError =
  "Divizia selectată nu mai este disponibilă pentru această locație. Reîncarcă opțiunile și încearcă din nou.";
const divisionUnavailableCodes = new Set([
  "responsible_division_inactive",
  "responsible_division_location_inactive",
  "responsible_division_mapping_inactive",
  "responsible_division_not_mapped_to_location",
]);

function isDivisionUnavailableError(caught: unknown): boolean {
  return (
    caught instanceof ApiError &&
    Boolean(caught.stableCode && divisionUnavailableCodes.has(caught.stableCode))
  );
}

function createdRequestPath(request: WorkRequestDto, focus = false): string {
  const params = new URLSearchParams({ created: request.code });
  if (focus) params.set("requestId", request.id);
  return `/requests?${params}`;
}

function toDueAtIso(
  dateValue: string,
  hourValue: string,
  minuteValue: string,
): string | undefined {
  if (!dateValue || !hourValue || !minuteValue) return undefined;
  const date = new Date(`${dateValue}T${hourValue}:${minuteValue}`);
  if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) return undefined;
  return date.toISOString();
}

export function CreateRequestPage(): React.JSX.Element {
  const auth = useAuth();
  const sharedFiles = useShareHandoff()?.files;
  const userId = auth.principal?.userId;
  const { context, begin } = useSessionRequestGuard(
    JSON.stringify([auth.principal?.roles, auth.principal?.locationIds]),
  );
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const kindParam = searchParams.get("kind");
  const kind = kindParam && Object.hasOwn(labels, kindParam) ? kindParam as WorkRequestKind : "PROBLEM_REPORT";
  const [optionsLoad, setOptionsLoad] = useState<{
    context: object; userId: string | undefined; status: "loading" | "ready" | "error";
    items: LocationOption[]; error?: string;
  }>();
  const [locationsRetry, setLocationsRetry] = useState(0);
  const [locationDraft, setLocationDraft] = useState({ userId, id: "", initialized: false, accessChanged: false });
  const locationId = locationDraft.userId === userId ? locationDraft.id : "";
  const currentOptions = optionsLoad?.context === context ? optionsLoad : undefined;
  const locationsReady = currentOptions?.status === "ready";
  const locationsLoading = !currentOptions || currentOptions.status === "loading";
  const locationsError = currentOptions?.status === "error" ? currentOptions.error ?? "Locațiile nu au putut fi încărcate." : "";
  const locations = locationsReady ? currentOptions.items : [];
  const locationVerified = locationsReady && locations.some((location) => location.id === locationId);
  const draftLocationName = optionsLoad && optionsLoad.userId === userId
    ? optionsLoad.items.find((location) => location.id === locationId)?.name
    : undefined;
  const [locationEdited, setLocationEdited] = useState(false);
  const setLocationId = (id: string) => {
    setLocationEdited(true);
    setLocationDraft({ userId, id, initialized: true, accessChanged: false });
  };
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [reportedSeverity, setReportedSeverity] = useState<"CRITICAL" | "HIGH" | "NORMAL" | "LOW">(
    "NORMAL",
  );
  const [assignees, setAssignees] = useState<DirectoryUserDto[]>([]);
  const [recommendedAssigneeId, setRecommendedAssigneeId] = useState("");
  const [recommendationReason, setRecommendationReason] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [eligibleAssignees, setEligibleAssignees] = useState<TaskAssignmentAssigneeOptionDto[]>([]);
  const [eligibleAssigneesContext, setEligibleAssigneesContext] = useState("");
  const [eligibleAssigneesLoading, setEligibleAssigneesLoading] = useState(false);
  const [eligibleAssigneesError, setEligibleAssigneesError] = useState("");
  const [eligibleAssigneesReloadKey, setEligibleAssigneesReloadKey] = useState(0);
  const [legacyDivisionOptions, setDivisionOptions] = useState<TaskAssignmentDivisionOptionDto[]>([]);
  const [divisionOptionsError, setDivisionOptionsError] = useState("");
  const [divisionOptionsLoading, setDivisionOptionsLoading] = useState(false);
  const [divisionOptionsReloadKey, setDivisionOptionsReloadKey] = useState(0);
  const [divisionChoice, setResponsibleDivisionId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [dueHour, setDueHour] = useState("");
  const [dueMinute, setDueMinute] = useState("00");
  const [requestedDecision, setRequestedDecision] = useState("");
  const [expectedBenefit, setExpectedBenefit] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const submissionInFlight = useRef(false);
  const [unconfirmedSubmission, setUnconfirmedSubmission] = useState<CreateWorkRequestInput>();
  const [creation, setCreation] = useState<{ request: WorkRequestDto; directlyAssigned: boolean }>();
  const createdRequest = creation?.request;
  const [photoStatus, setPhotoStatus] = useState<InitialRequestPhotoStatus>(emptyPhotoStatus);
  const creationIdempotencyKey = useRef(crypto.randomUUID());
  const successNavigationStarted = useRef(false);
  const release = useSyncExternalStore(subscribeReleaseCompatibility, getReleaseCompatibility);
  const scopedAssignment = useSyncExternalStore(subscribeReleaseCompatibility, supportsProblemAssignment);
  const reportTriageEnabled = useSyncExternalStore(subscribeReleaseCompatibility, canWriteProblemTriage);
  const [directSelected, setDirectSelected] = useState(true);
  const [scopedLoad, setScopedLoad] = useState<{
    context: object;
    key: string;
    options?: ProblemAssignmentOptionsDto;
    error?: string;
  }>();
  const scopedKey = scopedAssignment && kind === "PROBLEM_REPORT" && locationVerified
    ? `${locationId}:${divisionOptionsReloadKey}`
    : "";
  const scopedResult = scopedLoad?.context === context && scopedLoad.key === scopedKey ? scopedLoad : undefined;
  const mode = scopedResult?.options?.mode;
  const [managementLocations, setManagementLocations] = useState<string[]>([]);
  const [managementRetry, setManagementRetry] = useState(0);
  const [legacyManagementLoading, setManagementLoading] = useState(true);
  const [legacyManagementError, setManagementError] = useState("");
  const managementLoading = release === "checking" ||
    (release === "ready" && (scopedAssignment ? Boolean(scopedKey && !scopedResult) : legacyManagementLoading));
  const managementError = release === "ready"
    ? scopedAssignment ? scopedResult?.error ?? "" : legacyManagementError
    : release === "checking" ? "" : "Opțiunile de atribuire nu au putut fi verificate.";
  const isDirectProblemAssignment = kind === "PROBLEM_REPORT" && locationVerified && (
    scopedAssignment
      ? mode === "DIRECT_REQUIRED" || (mode === "DIRECT_OPTIONAL" && directSelected)
      : release === "ready" && managementLocations.includes(locationId)
  );
  const divisionOptions = scopedAssignment ? scopedResult?.options?.divisions ?? [] : legacyDivisionOptions;
  const singleDivision = scopedAssignment && divisionOptions.length === 1 ? divisionOptions[0] : undefined;
  const responsibleDivisionId = singleDivision?.divisionId ?? divisionChoice;
  const showReportDivision = reportTriageEnabled && kind === "PROBLEM_REPORT" && locationVerified &&
    !managementLoading && !managementError && !isDirectProblemAssignment;
  const [reportDivisionId, setReportDivisionId] = useState("");
  const [reportDivisionRetry, setReportDivisionRetry] = useState(0);
  const [reportCatalog, setReportCatalog] = useState<{
    context: object; locationId: string; options?: TaskAssignmentDivisionOptionDto[]; failed?: boolean;
  }>();
  const reportDivisionCatalog = reportCatalog?.context === context && reportCatalog.locationId === locationId
    ? reportCatalog : undefined;
  const reportDivisionValid = !reportDivisionId || Boolean(
    reportDivisionCatalog?.options?.some(division => division.divisionId === reportDivisionId),
  );

  useEffect(() => {
    if (!auth.token || !showReportDivision) return;
    let active = true;
    void listReportDivisions(auth.token, locationId)
      .then(options => {
        if (!active) return;
        setReportCatalog({ context, locationId, options });
        setReportDivisionId(current => options.some(division => division.divisionId === current) ? current : "");
      })
      .catch(() => { if (active) setReportCatalog({ context, locationId, failed: true }); });
    return () => { active = false; };
  }, [auth.token, context, locationId, reportDivisionRetry, showReportDivision]);

  useEffect(() => {
    let active = true;
    setManagementLocations([]);
    setManagementLoading(true);
    setManagementError("");
    if (!auth.token || scopedAssignment || release !== "ready" || kind !== "PROBLEM_REPORT") {
      setManagementLoading(false);
      return;
    }
    void listRequestManagementLocations(auth.token).then(rows => {
      if (active) setManagementLocations(rows);
    }).catch(() => {
      if (active) setManagementError("Autoritatea de atribuire nu a putut fi verificată.");
    }).finally(() => { if (active) setManagementLoading(false); });
    return () => { active = false; };
  }, [auth.token, kind, managementRetry, release, scopedAssignment]);

  useEffect(() => {
    if (!auth.token || !scopedKey) return;
    let active = true;
    void listProblemAssignmentOptions(auth.token, locationId)
      .then(options => { if (active) setScopedLoad({ context, key: scopedKey, options }); })
      .catch(() => {
        if (active) setScopedLoad({ context, key: scopedKey, error: "Opțiunile de atribuire nu au putut fi verificate." });
      });
    return () => { active = false; };
  }, [auth.token, context, locationId, scopedKey]);

  const divisionIsValid = Boolean(
    isDirectProblemAssignment &&
      locationId &&
      !divisionOptionsLoading &&
      !divisionOptionsError &&
      divisionOptions.some((division) => division.divisionId === responsibleDivisionId),
  );
  const eligibleContext = divisionIsValid
    ? JSON.stringify([auth.token, scopedAssignment, locationId, responsibleDivisionId])
    : "";
  const eligibleAssigneesReady = Boolean(
    eligibleContext &&
      eligibleAssigneesContext === eligibleContext &&
      !eligibleAssigneesLoading &&
      !eligibleAssigneesError,
  );
  const assigneeIsValid =
    eligibleAssigneesReady && eligibleAssignees.some((user) => user.userId === assigneeId);
  const dueAt = isDirectProblemAssignment
    ? toDueAtIso(dueDate, dueHour, dueMinute)
    : undefined;
  const dueDateInvalid = Boolean(
    isDirectProblemAssignment && dueDate && dueHour && dueMinute && !dueAt,
  );
  const locationsMessage = locationLoadMessage(
    locationsLoading,
    locationsError,
    locations.length,
  );

  useEffect(() => {
    const current = begin();
    setLocationDraft((draft) => draft.userId === userId
      ? draft : { userId, id: "", initialized: false, accessChanged: false });
    setOptionsLoad((previous) => ({ context, userId, status: "loading",
      items: previous && previous.userId === userId ? previous.items : [] }));
    if (!auth.token) return;
    void listLocations(auth.token)
      .then((items) => {
        if (!current()) return;
        setOptionsLoad({ context, userId, status: "ready", items });
        setLocationDraft((draft) => {
          if (!draft.initialized) return { userId, id: items[0]?.id ?? "", initialized: true, accessChanged: false };
          if (draft.id && !items.some((item) => item.id === draft.id)) {
            return { ...draft, id: "", accessChanged: true };
          }
          return draft;
        });
      })
      .catch((caught: unknown) => {
        if (!current()) return;
        setOptionsLoad((previous) => ({ context, userId, status: "error",
          items: previous && previous.userId === userId ? previous.items : [],
          error: caught instanceof Error ? caught.message : "Locațiile nu au putut fi încărcate." }));
      });
  }, [auth.token, begin, context, userId, locationsRetry]);

  useEffect(() => {
    setAssignees([]);
    setRecommendedAssigneeId("");
    if (!auth.token || !locationVerified || kind !== "PROBLEM_REPORT" ||
        isDirectProblemAssignment || managementLoading || managementError) return;
    let active = true;
    void listAssignableUsers(auth.token, locationId)
      .then((items) => {
        if (active) setAssignees(items);
      })
      .catch(() => {
        if (active) setAssignees([]);
      });
    return () => {
      active = false;
    };
  }, [auth.token, isDirectProblemAssignment, kind, locationId, locationVerified, managementError, managementLoading]);

  useEffect(() => {
    if (scopedAssignment) {
      setDivisionOptionsError("");
      setDivisionOptionsLoading(false);
      return;
    }
    void divisionOptionsReloadKey;
    setDivisionOptions([]);
    setResponsibleDivisionId("");
    setAssigneeId("");
    setDivisionOptionsError("");
    if (!auth.token || !locationId || !isDirectProblemAssignment) {
      setDivisionOptionsLoading(false);
      return;
    }

    let active = true;
    setDivisionOptionsLoading(true);
    void listAssignmentDivisionOptions(auth.token, locationId)
      .then((items) => {
        if (!active) return;
        setDivisionOptions(items);
        setResponsibleDivisionId(items.find(option => option.preferred)?.divisionId ?? "");
      })
      .catch(() => {
        if (active) setDivisionOptionsError(divisionOptionsLoadError);
      })
      .finally(() => {
        if (active) setDivisionOptionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [auth.token, divisionOptionsReloadKey, isDirectProblemAssignment, locationId, scopedAssignment]);

  useEffect(() => {
    void eligibleAssigneesReloadKey;
    setAssigneeId("");
    setEligibleAssignees([]);
    setEligibleAssigneesContext("");
    setEligibleAssigneesError("");
    if (!auth.token || !eligibleContext) {
      setEligibleAssigneesLoading(false);
      return;
    }
    let active = true;
    setEligibleAssigneesLoading(true);
    const loadAssignees = scopedAssignment ? listProblemAssignmentAssignees : listAssignmentEligibleAssignees;
    void loadAssignees(auth.token, locationId, responsibleDivisionId)
      .then((items) => {
        if (!active) return;
        setEligibleAssignees(items);
        setEligibleAssigneesContext(eligibleContext);
      })
      .catch(() => {
        if (active) setEligibleAssigneesError(eligibleAssigneesLoadError);
      })
      .finally(() => {
        if (active) setEligibleAssigneesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [auth.token, eligibleAssigneesReloadKey, eligibleContext, locationId, responsibleDivisionId, scopedAssignment]);

  function clearAssignee(): void {
    setAssigneeId("");
    setEligibleAssignees([]);
    setEligibleAssigneesContext("");
    setEligibleAssigneesError("");
  }

  function reloadAssignmentOptions(): void {
    clearAssignee();
    setResponsibleDivisionId("");
    setDivisionOptionsReloadKey(current => current + 1);
  }

  useEffect(() => {
    if (!createdRequest || successNavigationStarted.current) return;
    const noPhotos = photoStatus.selected === 0;
    const allPhotosAvailable =
      photoStatus.selected > 0 && photoStatus.pending === 0 && photoStatus.failed === 0;
    if (!noPhotos && !allPhotosAvailable) return;
    successNavigationStarted.current = true;
    navigate(createdRequestPath(createdRequest));
  }, [createdRequest, navigate, photoStatus]);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!auth.token || createdRequest || submissionInFlight.current) return;
    setError("");
    if (!unconfirmedSubmission) {
      if (!locationVerified) return;
      if (kind === "PROBLEM_REPORT" && (managementLoading || managementError)) return;
      if (reportDivisionId && (!showReportDivision || !reportDivisionValid)) return;
      if (isDirectProblemAssignment && !divisionIsValid) {
        setError("Selectează divizia responsabilă.");
        return;
      }
      if (isDirectProblemAssignment && !assigneeIsValid) {
        setError("Selectează executantul.");
        return;
      }
      if (isDirectProblemAssignment && !dueAt) {
        setError("Responsabilul și termenul valid, strict în viitor, sunt obligatorii.");
        return;
      }
    }
    const input: CreateWorkRequestInput = unconfirmedSubmission ?? {
      ...(kind === "PROBLEM_REPORT" && scopedAssignment
        ? { submissionMode: isDirectProblemAssignment ? "ASSIGN_DIRECTLY" : "REPORT" }
        : {}),
      assigneeId: isDirectProblemAssignment ? assigneeId : undefined,
      description,
      dueAt,
      expectedBenefit: kind === "SUGGESTION" ? expectedBenefit : undefined,
      kind,
      locationId,
      recommendationReason:
        kind === "PROBLEM_REPORT" && !isDirectProblemAssignment && recommendedAssigneeId
          ? recommendationReason || undefined
          : undefined,
      recommendedAssigneeId:
        kind === "PROBLEM_REPORT" && !isDirectProblemAssignment && recommendedAssigneeId
          ? recommendedAssigneeId
          : undefined,
      reportedSeverity: kind === "PROBLEM_REPORT" ? reportedSeverity : undefined,
      responsibleDivisionId: isDirectProblemAssignment ? responsibleDivisionId : undefined,
      ...(showReportDivision && reportDivisionId ? { triageDivisionId: reportDivisionId } : {}),
      requestedDecision: kind === "APPROVAL_REQUEST" ? requestedDecision : undefined,
      title,
    };
    submissionInFlight.current = true;
    setPending(true);
    try {
      const created = await createRequest(auth.token, input, creationIdempotencyKey.current);
      setUnconfirmedSubmission(undefined);
      setCreation({
        request: created,
        directlyAssigned: Boolean(input.assigneeId && (created.initialAssignedTaskId ?? created.assignedTaskId)),
      });
    } catch (caught) {
      if (caught instanceof PwaUpdateBlocked) {
        setError(caught.message);
        return;
      }
      if (!(caught instanceof ApiError) || caught.status >= 500 || caught.status === 408) {
        if (kind === "PROBLEM_REPORT") {
          setUnconfirmedSubmission(input);
          setError("Trimiterea nu a fost confirmată. Verifică rezultatul folosind aceeași cerere.");
        } else {
          setError(caught instanceof Error ? caught.message : "Cererea nu a putut fi trimisă.");
        }
        return;
      }
      if (unconfirmedSubmission && (caught.status === 403 || caught.stableCode === "idempotency_conflict")) {
        setError("Rezultatul nu poate fi confirmat cu accesul și datele curente. Verifică Cereri înainte de o nouă trimitere.");
        return;
      }
      setUnconfirmedSubmission(undefined);
      if (scopedAssignment && ["request_management_forbidden", "request_forbidden",
        "request_direct_assignment_required", "assignee_not_eligible_for_division"].includes(caught.stableCode ?? "")) {
        setError(caught.stableCode === "assignee_not_eligible_for_division" ? assigneeUnavailableError :
          caught.stableCode === "request_direct_assignment_required" ? caught.message :
          "Accesul la atribuire s-a schimbat. Verifică opțiunile actualizate.");
        reloadAssignmentOptions();
        if (caught.stableCode === "request_forbidden") setLocationsRetry(current => current + 1);
      } else if (input.triageDivisionId && isDivisionUnavailableError(caught)) {
        setReportDivisionId("");
        setReportCatalog(undefined);
        setReportDivisionRetry(current => current + 1);
        setError("Divizia aleasă nu mai este disponibilă. Poți alege altă divizie sau raporta fără divizie.");
      } else if (isDivisionUnavailableError(caught)) {
        clearAssignee();
        setResponsibleDivisionId("");
        setDivisionOptions([]);
        setError(divisionUnavailableError);
        setDivisionOptionsReloadKey((current) => current + 1);
      } else if (caught.stableCode === "assignee_not_eligible_for_division") {
        clearAssignee();
        setError(assigneeUnavailableError);
        setEligibleAssigneesReloadKey((current) => current + 1);
      } else {
        setError(caught.message);
      }
    } finally {
      submissionInFlight.current = false;
      setPending(false);
    }
  }

  if (locationsReady && locations.length === 0 && !unconfirmedSubmission) {
    const executive = auth.principal?.roles.includes("EXECUTIVE_MANAGER");
    return (
      <section className="form-page">
        <p className="eyebrow">CERERE NOUĂ</p>
        <div className="page-title"><BackButton /><h1>{labels[kind]}</h1></div>
        <SetupGuidance title="Nu ai acces la o locație pentru această cerere">
          <p>{executive ? "Crearea unei locații nu îți acordă automat acces operațional." : "Solicită unui administrator acces la locația potrivită."}</p>
          {executive ? <Link className="primary compact" to="/admin/users">Verifică accesul meu</Link> : null}
          <Link className="secondary compact" to="/">Acasă</Link>
        </SetupGuidance>
      </section>
    );
  }

  return (
    <section className="form-page">
      <p className="eyebrow">CERERE NOUĂ</p>
      <div className="page-title"><BackButton /><h1>{labels[kind]}</h1></div>
      <form
        data-navigation-draft={Boolean(locationEdited || reportedSeverity !== "NORMAL" ||
          title || description || requestedDecision || expectedBenefit ||
          recommendationReason || recommendedAssigneeId || divisionChoice || assigneeId || dueDate || reportDivisionId ||
          !directSelected || unconfirmedSubmission || photoStatus.selected)}
        data-navigation-pending={pending || photoStatus.pending > 0}
        onSubmit={(event) => void submit(event)}
      >
        <fieldset aria-label="Datele cererii" disabled={pending || Boolean(unconfirmedSubmission)} style={{ display: "contents" }}>
        <label>
          Locația
          {locationsMessage ? (
            <span className={locationsError ? "error" : "muted"}>{locationsMessage}</span>
          ) : null}
          {locations.length > 0 || locationId ? (
            <select
              disabled={!locationsReady || pending || Boolean(createdRequest)}
              onChange={(event) => {
                clearAssignee();
                setReportDivisionId("");
                setReportCatalog(undefined);
                setResponsibleDivisionId("");
                setDivisionOptions([]);
                if (scopedAssignment) setDivisionOptionsReloadKey(current => current + 1);
                setLocationId(event.target.value);
              }}
              value={locationId}
            >
              {!locationId ? <option value="">Alege locația</option> : null}
              {!locationsReady && locationId ? <option value={locationId}>{draftLocationName ?? "Locația selectată"} — acces neverificat</option> : null}
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name}
                </option>
              ))}
            </select>
          ) : null}
          {locationsReady && locationDraft.userId === userId && locationDraft.accessChanged ? (
            <small role="status">Accesul la locația selectată s-a schimbat. Alege o locație disponibilă.</small>
          ) : null}
        </label>
        {locationsError ? <button className="secondary compact" type="button" onClick={() => setLocationsRetry((value) => value + 1)}>Reîncarcă locațiile</button> : null}
        {kind === "PROBLEM_REPORT" ? (
          <>
            {mode === "DIRECT_OPTIONAL" ? (
              <label className="choice">
                <input type="checkbox" checked={directSelected} disabled={Boolean(createdRequest)}
                  onChange={event => {
                    clearAssignee();
                    if (event.target.checked) setReportDivisionId("");
                    setError("");
                    setDirectSelected(event.target.checked);
                  }} />
                Atribuie direct ca Task
              </label>
            ) : null}
            {mode === "NO_ELIGIBLE_ASSIGNEES" ? (
              <p role="status">În aria ta nu sunt executanți eligibili. Poți raporta problema.</p>
            ) : null}
            <label>
              Prioritatea percepută
              <select
                onChange={(event) =>
                  setReportedSeverity(event.target.value as "CRITICAL" | "HIGH" | "NORMAL" | "LOW")
                }
                value={reportedSeverity}
              >
                <option value="CRITICAL">Critică</option>
                <option value="HIGH">Ridicată</option>
                <option value="NORMAL">Normală</option>
                <option value="LOW">Scăzută</option>
              </select>
            </label>
            {showReportDivision ? (
              <label>
                Divizia responsabilă (opțional)
                <select value={reportDivisionId} disabled={!reportDivisionCatalog?.options || Boolean(createdRequest)}
                  onChange={event => {
                    setReportDivisionId(event.target.value);
                    setError("");
                  }}>
                  <option value="">Fără divizie</option>
                  {reportDivisionCatalog?.options?.map(division =>
                    <option key={division.divisionId} value={division.divisionId}>{division.name}</option>)}
                </select>
                {reportDivisionCatalog?.failed ? (
                  <>
                    <small role="status">Diviziile nu au putut fi verificate.</small>
                    <button className="secondary compact" type="button" onClick={() => {
                      setReportDivisionId("");
                      setReportCatalog(undefined);
                      setReportDivisionRetry(current => current + 1);
                    }}>Reîncarcă diviziile</button>
                  </>
                ) : !reportDivisionCatalog ? <small role="status">Se verifică diviziile…</small> : null}
              </label>
            ) : null}
            {reportDivisionId && !showReportDivision && !isDirectProblemAssignment && !managementLoading && !managementError ? (
              <p role="status">Divizia selectată nu poate fi transmisă acum.{" "}
                <button className="secondary compact" type="button" onClick={() => setReportDivisionId("")}>
                  Elimină divizia
                </button>
              </p>
            ) : null}
            {isDirectProblemAssignment ? (
              <>
                <label>
                  Divizie responsabilă
                  {singleDivision ? <output>{singleDivision.name}</output> : <select
                    disabled={
                      pending ||
                      divisionOptionsLoading ||
                      Boolean(divisionOptionsError) ||
                      divisionOptions.length === 0
                    }
                    onChange={(event) => {
                      clearAssignee();
                      setError("");
                      setResponsibleDivisionId(event.target.value);
                    }}
                    required
                    value={responsibleDivisionId}
                  >
                    <option value="">Alege divizia</option>
                    {divisionOptions.map((division) => (
                      <option key={division.divisionId} value={division.divisionId}>
                        {division.name}
                      </option>
                    ))}
                  </select>}
                  {divisionOptionsLoading ? (
                    <small className="helper">Se încarcă diviziile…</small>
                  ) : null}
                  {!divisionOptionsLoading && divisionOptionsError ? (
                    <>
                      <small className="error">{divisionOptionsError}</small>
                      <button
                        className="secondary compact"
                        disabled={pending}
                        onClick={() => setDivisionOptionsReloadKey((current) => current + 1)}
                        type="button"
                      >
                        Reîncearcă
                      </button>
                    </>
                  ) : null}
                  {!divisionOptionsLoading &&
                  !divisionOptionsError &&
                  divisionOptions.length === 0 ? (
                    <small className="muted">
                      Nu există o divizie activă configurată pentru această locație.
                    </small>
                  ) : null}
                  {!divisionOptionsLoading &&
                  !divisionOptionsError &&
                  divisionOptions.length > 0 &&
                  !responsibleDivisionId ? (
                    <small className="helper">Selectează divizia responsabilă.</small>
                  ) : null}
                </label>
                <label>
                  Executant
                  <select
                    disabled={pending || !eligibleAssigneesReady || eligibleAssignees.length === 0}
                    onChange={(event) => setAssigneeId(event.target.value)}
                    required
                    value={assigneeId}
                  >
                    <option value="">
                      {!divisionIsValid
                        ? "Selectează mai întâi divizia"
                        : eligibleAssigneesLoading
                          ? "Se încarcă executanții..."
                          : "Selectează executantul"}
                    </option>
                    {eligibleAssigneesReady ? eligibleAssignees.map((assignee) => (
                      <option key={assignee.userId} value={assignee.userId}>
                        {assignee.displayName}
                      </option>
                    )) : null}
                  </select>
                  {eligibleAssigneesError ? (
                    <>
                      <small className="error">{eligibleAssigneesError}</small>
                      <button
                        className="secondary compact"
                        disabled={pending}
                        onClick={() => {
                          clearAssignee();
                          if (scopedAssignment) reloadAssignmentOptions();
                          else setEligibleAssigneesReloadKey((current) => current + 1);
                        }}
                        type="button"
                      >
                        Reîncarcă executanții
                      </button>
                    </>
                  ) : null}
                  {eligibleAssigneesReady && eligibleAssignees.length === 0 ? (
                    <small className="muted">
                      Nu există utilizatori eligibili configurați pentru această divizie.
                      {scopedAssignment ? (
                        <button className="secondary compact" type="button" onClick={reloadAssignmentOptions}>
                          Verifică opțiunile
                        </button>
                      ) : null}
                    </small>
                  ) : null}
                </label>
                <label>
                  Data termenului
                  <TaskDeadlinePicker
                    aria-describedby={dueDateInvalid ? "request-deadline-error" : undefined}
                    disabled={pending}
                    onClear={() => {
                      setDueDate("");
                      setDueHour("");
                      setDueMinute("00");
                    }}
                    onConfirm={({ date, hour, minute }) => {
                      setDueDate(date);
                      setDueHour(hour);
                      setDueMinute(minute);
                    }}
                    value={{ date: dueDate, hour: dueHour, minute: dueMinute }}
                    status={dueDateInvalid ? "error" : undefined}
                  />
                  {dueDateInvalid ? (
                    <small className="error" id="request-deadline-error" role="alert">
                      Termenul trebuie să fie în viitor.
                    </small>
                  ) : null}
                </label>
              </>
            ) : !managementLoading && !managementError ? (
              <>
                <label>
                  Recomandă un responsabil
                  <select
                    onChange={(event) => setRecommendedAssigneeId(event.target.value)}
                    value={recommendedAssigneeId}
                  >
                    <option value="">Fără responsabil recomandat</option>
                    {assignees.map((assignee) => (
                      <option key={assignee.id} value={assignee.id}>
                        {assignee.displayName}
                      </option>
                    ))}
                  </select>
                  <small className="helper">
                    Recomandarea devine atribuire după decizia unui manager autorizat.
                  </small>
                </label>
                {recommendedAssigneeId ? (
                  <label>
                    Motivul recomandării
                    <textarea
                      maxLength={1000}
                      onChange={(event) => setRecommendationReason(event.target.value)}
                      placeholder="De ce este această persoană potrivită?"
                      rows={2}
                      value={recommendationReason}
                    />
                  </label>
                ) : null}
              </>
            ) : null}
          </>
        ) : null}
        <label>
          Titlu
          <input
            maxLength={160}
            onChange={(event) => setTitle(event.target.value)}
            required
            value={title}
          />
        </label>
        <label>
          Descriere
          <textarea
            onChange={(event) => setDescription(event.target.value)}
            required
            rows={5}
            value={description}
          />
        </label>
        {kind === "APPROVAL_REQUEST" ? (
          <label>
            Ce decizie soliciți?
            <textarea
              onChange={(event) => setRequestedDecision(event.target.value)}
              required
              rows={3}
              value={requestedDecision}
            />
          </label>
        ) : null}
        {kind === "SUGGESTION" ? (
          <label>
            Care este beneficiul așteptat?
            <textarea
              onChange={(event) => setExpectedBenefit(event.target.value)}
              required
              rows={3}
              value={expectedBenefit}
            />
          </label>
        ) : null}
        {auth.token ? (
          <InitialRequestPhotoUploader
            initialFiles={kind === "PROBLEM_REPORT" ? sharedFiles : undefined}
            kind={kind}
            onStatusChange={setPhotoStatus}
            requestId={createdRequest?.id}
            token={auth.token}
          />
        ) : null}
        </fieldset>
        {error ? <p className="error" role="alert">{error}</p> : null}
        {createdRequest && photoStatus.selected > 0 && photoStatus.pending > 0 ? (
          <p aria-live="polite" className="success">
            {creation?.directlyAssigned
              ? "Taskul a fost creat și atribuit. Se încarcă fișierele…"
              : `Cererea ${createdRequest.code} a fost creată. Se încarcă fotografiile…`}
          </p>
        ) : null}
        {createdRequest && photoStatus.pending === 0 && photoStatus.failed > 0 ? (
          <div aria-live="assertive" className="error" role="alert">
            <p>{creation?.directlyAssigned
              ? "Taskul a fost atribuit, dar unele fișiere nu au putut fi încărcate."
              : "Cererea a fost creată, dar unele fotografii nu au putut fi încărcate."}</p>
            <p>
              Cererea {createdRequest.code}: {photoStatus.succeeded} reușite, {photoStatus.failed}{" "}
              eșuate.
            </p>
            <button
              className="secondary compact"
              onClick={() => navigate(createdRequestPath(createdRequest, true))}
              type="button"
            >
              Deschide cererea
            </button>
          </div>
        ) : null}
        {kind === "PROBLEM_REPORT" && locationVerified && managementLoading && !unconfirmedSubmission ? (
          <p role="status">Se verifică opțiunile de atribuire…</p>
        ) : null}
        {kind === "PROBLEM_REPORT" && managementError && !unconfirmedSubmission ? (
          <div role="alert">
            <p className="error">{managementError}</p>
            <button type="button" className="secondary compact" onClick={() => {
              void checkReleaseCompatibility();
              reloadAssignmentOptions();
              setManagementRetry(current => current + 1);
            }}>Reîncarcă opțiunile</button>
          </div>
        ) : null}
        <button
          className="primary"
          disabled={
            pending ||
            Boolean(createdRequest) ||
            (!unconfirmedSubmission && (
              (kind === "PROBLEM_REPORT" && (managementLoading || Boolean(managementError))) ||
              (Boolean(reportDivisionId) && (!showReportDivision || !reportDivisionValid)) ||
              !locationVerified ||
              (isDirectProblemAssignment && (!assigneeIsValid || !dueAt || !divisionIsValid))
            ))
          }
          type="submit"
        >
          {createdRequest ? (creation?.directlyAssigned ? "Task atribuit" : "Cerere creată") :
            pending ? "Se trimite…" : unconfirmedSubmission ? "Verifică rezultatul" :
            isDirectProblemAssignment ? "Creează și atribuie Task" :
            kind === "PROBLEM_REPORT" ? "Raportează problema" : "Trimite cererea"}
        </button>
      </form>
    </section>
  );
}
