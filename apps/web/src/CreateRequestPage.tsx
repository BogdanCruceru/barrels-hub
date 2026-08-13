import {
  type CreateWorkRequestInput,
  type DirectoryUserDto,
  pilotLocations,
  type WorkRequestKind,
} from "@barrels/contracts";
import { type FormEvent, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { createRequest, listAssignableUsers, listLocations } from "./api";
import { useAuth } from "./auth";

interface LocationOption {
  id: string;
  name: string;
}

function allowedPilotLocations(locationIds: readonly string[]): LocationOption[] {
  const allowed = new Set(locationIds);
  return pilotLocations
    .filter((location) => allowed.has(location.id))
    .map(({ id, name }) => ({ id, name }));
}

const labels: Record<WorkRequestKind, string> = {
  APPROVAL_REQUEST: "Solicită o aprobare",
  PROBLEM_REPORT: "Raportează o problemă",
  SUGGESTION: "Trimite o sugestie",
};

export function CreateRequestPage(): React.JSX.Element {
  const auth = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialKind = (searchParams.get("kind") as WorkRequestKind | null) ?? "PROBLEM_REPORT";
  const [kind, setKind] = useState<WorkRequestKind>(initialKind);
  const initialLocations = allowedPilotLocations(auth.principal?.locationIds ?? []);
  const [locations, setLocations] = useState<LocationOption[]>(initialLocations);
  const [locationId, setLocationId] = useState(initialLocations[0]?.id ?? "");
  const [locationsLoading, setLocationsLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [reportedSeverity, setReportedSeverity] = useState<"CRITICAL" | "HIGH" | "NORMAL" | "LOW">(
    "NORMAL",
  );
  const [assignees, setAssignees] = useState<DirectoryUserDto[]>([]);
  const [recommendedAssigneeId, setRecommendedAssigneeId] = useState("");
  const [recommendationReason, setRecommendationReason] = useState("");
  const [requestedDecision, setRequestedDecision] = useState("");
  const [expectedBenefit, setExpectedBenefit] = useState("");
  const [locationsError, setLocationsError] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!auth.token) {
      setLocationsLoading(false);
      return;
    }
    const fallbackLocations = allowedPilotLocations(auth.principal?.locationIds ?? []);
    setLocations((current) => (current.length > 0 ? current : fallbackLocations));
    setLocationId((current) => current || fallbackLocations[0]?.id || "");
    setLocationsError("");
    setLocationsLoading(true);
    void listLocations(auth.token)
      .then((items) => {
        const availableLocations = items.length > 0 ? items : fallbackLocations;
        setLocations(availableLocations);
        setLocationId((current) =>
          availableLocations.some((location) => location.id === current)
            ? current
            : availableLocations[0]?.id || "",
        );
      })
      .catch((caught) => {
        setLocations(fallbackLocations);
        setLocationId((current) => current || fallbackLocations[0]?.id || "");
        setLocationsError(
          caught instanceof Error ? caught.message : "Locațiile nu au putut fi încărcate.",
        );
      })
      .finally(() => {
        setLocationsLoading(false);
      });
  }, [auth.principal?.locationIds, auth.token]);

  useEffect(() => {
    if (!auth.token || !locationId || kind !== "PROBLEM_REPORT") {
      setAssignees([]);
      setRecommendedAssigneeId("");
      return;
    }
    void listAssignableUsers(auth.token, locationId).then((items) => {
      setAssignees(items);
      setRecommendedAssigneeId("");
    });
  }, [auth.token, kind, locationId]);

  const canAssignDirectly = Boolean(
    auth.principal?.roles.some(
      (role) => role === "EXECUTIVE_MANAGER" || role === "DIVISION_MANAGER",
    ),
  );

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!auth.token) return;
    setError("");
    setPending(true);
    try {
      const input: CreateWorkRequestInput = {
        description,
        expectedBenefit: kind === "SUGGESTION" ? expectedBenefit : undefined,
        kind,
        locationId,
        recommendationReason:
          kind === "PROBLEM_REPORT" && recommendedAssigneeId && !canAssignDirectly
            ? recommendationReason || undefined
            : undefined,
        recommendedAssigneeId:
          kind === "PROBLEM_REPORT" && recommendedAssigneeId ? recommendedAssigneeId : undefined,
        reportedSeverity: kind === "PROBLEM_REPORT" ? reportedSeverity : undefined,
        requestedDecision: kind === "APPROVAL_REQUEST" ? requestedDecision : undefined,
        title,
      };
      const created = await createRequest(auth.token, input);
      navigate(`/requests?created=${created.code}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Cererea nu a putut fi trimisă.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="form-page">
      <p className="eyebrow">CERERE NOUĂ</p>
      <h1>{labels[kind]}</h1>
      <form onSubmit={(event) => void submit(event)}>
        <label>
          Tipul cererii
          <select onChange={(event) => setKind(event.target.value as WorkRequestKind)} value={kind}>
            {Object.entries(labels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Locația
          <select
            aria-busy={locationsLoading}
            disabled={locations.length === 0}
            onChange={(event) => setLocationId(event.target.value)}
            value={locationId}
          >
            {locations.length === 0 ? (
              <option value="">
                {locationsLoading ? "Se încarcă locațiile…" : "Nicio locație disponibilă"}
              </option>
            ) : null}
            {locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </select>
        </label>
        {locationsError ? <p className="error">{locationsError}</p> : null}
        {kind === "PROBLEM_REPORT" ? (
          <>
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
            <label>
              {canAssignDirectly ? "Atribuie direct unui responsabil" : "Recomandă un responsabil"}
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
                {canAssignDirectly
                  ? "Selectarea creează și atribuie imediat taskul."
                  : "Recomandarea devine activă numai după aprobarea unui Executive sau Division Manager."}
              </small>
            </label>
            {recommendedAssigneeId && !canAssignDirectly ? (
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
        {error ? <p className="error">{error}</p> : null}
        <button className="primary" disabled={pending || !locationId} type="submit">
          {pending ? "Se trimite…" : "Trimite cererea"}
        </button>
      </form>
    </section>
  );
}
