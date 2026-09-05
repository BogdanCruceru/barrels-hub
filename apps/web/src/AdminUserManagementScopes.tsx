import type {
  AdminCreateUserManagementScopeInput,
  AdminDivisionDto,
  AdminLocationDto,
  AdminUserDto,
  AdminUserManagementScopeDto,
  LocationDivisionDto,
} from "@barrels/contracts";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  activateAdminUserManagementScope,
  ApiError,
  createAdminUserManagementScope,
  deactivateAdminUserManagementScope,
  listAdminDivisions,
  listAdminLocationDivisions,
  listAdminLocations,
  listAdminUserManagementScopes,
} from "./api";

interface Catalog {
  locations: AdminLocationDto[];
  divisions: AdminDivisionDto[];
  mappings: LocationDivisionDto[];
}

interface Props {
  token: string;
  user: AdminUserDto;
  contextDirty: boolean;
  userPending: boolean;
  refreshUser: () => Promise<"failed" | "missing" | "updated">;
}

function scopeErrorMessage(error: unknown): string {
  const messages: Record<string, string> = {
    management_scope_already_active: "Autoritatea managerială este deja activă.",
    management_scope_already_inactive: "Autoritatea managerială este deja inactivă.",
    management_scope_inactive_exists:
      "Autoritatea managerială există deja, dar este inactivă. Reactivează înregistrarea existentă.",
    management_scope_user_inactive:
      "Utilizatorul este inactiv. Crearea și reactivarea sunt blocate.",
    management_scope_role_incompatible:
      "Rolurile salvate nu permit acest tip de autoritate managerială.",
    management_scope_location_access_missing:
      "Locația nu este în accesul actual al utilizatorului.",
    management_scope_parent_inactive: "Locația sau divizia este inactivă.",
    management_scope_mapping_unavailable:
      "Asocierea activă Locație–Divizie nu mai este disponibilă.",
    management_scope_conflict: "Configurația s-a schimbat. Verifică datele înainte de a reîncerca.",
    management_scope_not_found: "Autoritatea managerială nu mai există.",
    user_not_found: "Utilizatorul nu mai există.",
    location_not_found: "Locația nu mai există.",
    division_not_found: "Divizia nu mai există.",
  };
  if (error instanceof ApiError) {
    if (error.status === 403) return "Nu ai permisiunea de a configura autoritatea managerială.";
    const message = error.stableCode ? messages[error.stableCode] : undefined;
    if (message) return message;
  }
  return "Autoritatea managerială nu a putut fi actualizată.";
}

function activationProblem(
  user: AdminUserDto,
  scope: AdminCreateUserManagementScopeInput,
  catalog: Catalog | null,
): string | null {
  if (!user.active) return "Utilizator inactiv";
  if (user.roles.includes("EXECUTIVE_MANAGER"))
    return "Executive Manager nu are nevoie de scope-uri";
  const requiredRole = scope.divisionId === null ? "LOCATION_MANAGER" : "DIVISION_MANAGER";
  if (!user.roles.includes(requiredRole)) return "Rol incompatibil";
  if (!user.locationIds.includes(scope.locationId)) return "Locație fără acces actual";
  if (!catalog) return "Catalog indisponibil";
  if (!catalog.locations.some((location) => location.id === scope.locationId && location.active))
    return "Locație inactivă sau indisponibilă";
  if (scope.divisionId === null) return null;
  if (!catalog.divisions.some((division) => division.id === scope.divisionId && division.active))
    return "Divizie inactivă sau indisponibilă";
  if (
    !catalog.mappings.some(
      (mapping) =>
        mapping.locationId === scope.locationId &&
        mapping.divisionId === scope.divisionId &&
        mapping.active,
    )
  )
    return "Asociere Locație–Divizie inactivă sau indisponibilă";
  return null;
}

export function AdminUserManagementScopes({
  token,
  user,
  contextDirty,
  userPending,
  refreshUser,
}: Props): React.JSX.Element {
  const titleId = useId();
  const [scopes, setScopes] = useState<AdminUserManagementScopeDto[]>([]);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [catalogError, setCatalogError] = useState("");
  const [actionError, setActionError] = useState("");
  const [success, setSuccess] = useState("");
  const [contextStale, setContextStale] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [requestedType, setRequestedType] = useState<"specific" | "location">("specific");
  const [locationId, setLocationId] = useState("");
  const [divisionId, setDivisionId] = useState("");
  const generation = useRef(0);
  const busy = useRef(false);

  const load = useCallback(
    async (revision: number): Promise<boolean> => {
      setLoading(true);
      setListError("");
      setCatalogError("");
      const [scopeResult, catalogResult] = await Promise.allSettled([
        listAdminUserManagementScopes(token, user.id),
        Promise.all([
          listAdminLocations(token),
          listAdminDivisions(token),
          listAdminLocationDivisions(token),
        ]),
      ]);
      if (generation.current !== revision) return false;
      if (scopeResult.status === "fulfilled") setScopes(scopeResult.value);
      else setListError("Autoritatea managerială nu a putut fi încărcată.");
      if (catalogResult.status === "fulfilled") {
        const [locations, divisions, mappings] = catalogResult.value;
        setCatalog({ locations, divisions, mappings });
      } else {
        setCatalog(null);
        setCatalogError(
          "Catalogul nu a putut fi încărcat. Crearea și reactivarea sunt indisponibile.",
        );
      }
      setLoading(false);
      return scopeResult.status === "fulfilled" && catalogResult.status === "fulfilled";
    },
    [token, user.id],
  );

  useEffect(() => {
    const revision = ++generation.current;
    void load(revision);
    return () => {
      generation.current += 1;
    };
  }, [load]);

  const executive = user.roles.includes("EXECUTIVE_MANAGER");
  const canSpecific = !executive && user.roles.includes("DIVISION_MANAGER");
  const canLocationWide = !executive && user.roles.includes("LOCATION_MANAGER");
  const scopeType =
    canSpecific && canLocationWide ? requestedType : canLocationWide ? "location" : "specific";
  const selectedScope = { locationId, divisionId: scopeType === "location" ? null : divisionId };
  const duplicate = scopes.find(
    (scope) =>
      scope.locationId === selectedScope.locationId &&
      scope.divisionId === selectedScope.divisionId,
  );
  const disabled =
    loading ||
    pending !== null ||
    userPending ||
    contextDirty ||
    contextStale ||
    Boolean(listError);
  const activationDisabled =
    disabled || !catalog || !user.active || (!canSpecific && !canLocationWide);
  const availableLocations =
    catalog?.locations.filter(
      (location) => location.active && user.locationIds.includes(location.id),
    ) ?? [];
  const availableDivisions =
    catalog?.divisions.filter(
      (division) =>
        division.active &&
        catalog.mappings.some(
          (mapping) =>
            mapping.active &&
            mapping.locationId === locationId &&
            mapping.divisionId === division.id,
        ),
    ) ?? [];

  async function mutate(
    key: string,
    action: () => Promise<AdminUserManagementScopeDto>,
  ): Promise<void> {
    if (busy.current || disabled) return;
    busy.current = true;
    const revision = generation.current;
    setPending(key);
    setActionError("");
    setSuccess("");
    try {
      let saved: AdminUserManagementScopeDto;
      try {
        saved = await action();
      } catch (error) {
        if (generation.current !== revision) return;
        let refreshed = false;
        if (error instanceof ApiError && (error.status === 409 || error.status === 404)) {
          setContextStale(true);
          const userResult = await refreshUser();
          if (generation.current !== revision || userResult === "missing") return;
          setContextStale(userResult !== "updated");
          const reloaded = await load(revision);
          if (generation.current !== revision) return;
          refreshed = userResult === "updated" && reloaded;
          setActionError(
            `${scopeErrorMessage(error)} ${
              refreshed
                ? "Datele au fost reîncărcate."
                : "Datele actuale nu au putut fi reîncărcate. Reîncearcă actualizarea."
            }`,
          );
        } else setActionError(scopeErrorMessage(error));
        return;
      }
      if (generation.current !== revision) return;
      // Keep the authoritative mutation DTO even if the subsequent GET fails.
      setScopes((current) =>
        current.some((scope) => scope.id === saved.id)
          ? current.map((scope) => (scope.id === saved.id ? saved : scope))
          : [...current, saved],
      );
      setSuccess(
        "Autoritatea managerială a fost salvată. Permisiunile operaționale nu s-au schimbat.",
      );
      const refreshed = await load(revision);
      if (generation.current === revision && !refreshed)
        setActionError(
          "Salvarea a reușit, dar datele nu au putut fi reîncărcate. Reîncearcă actualizarea.",
        );
    } finally {
      if (generation.current === revision) {
        busy.current = false;
        setPending(null);
      }
    }
  }

  function create(): void {
    if (activationDisabled || duplicate || activationProblem(user, selectedScope, catalog)) return;
    void mutate("create", () => createAdminUserManagementScope(token, user.id, selectedScope));
  }

  async function retry(): Promise<void> {
    if (busy.current || loading || userPending) return;
    busy.current = true;
    const revision = generation.current;
    setPending("refresh");
    setActionError("");
    try {
      if (contextStale) {
        const userResult = await refreshUser();
        if (generation.current !== revision || userResult === "missing") return;
        if (userResult !== "updated") {
          setActionError(
            "Utilizatorul nu a putut fi reîncărcat. Configurarea rămâne blocată până la actualizare.",
          );
          return;
        }
        setContextStale(false);
      }
      await load(revision);
    } finally {
      if (generation.current === revision) {
        busy.current = false;
        setPending(null);
      }
    }
  }

  return (
    <section
      aria-labelledby={titleId}
      className="management-scopes-section"
      aria-busy={loading || pending !== null}
    >
      <div>
        <h3 id={titleId}>Autoritate managerială</h3>
        <p className="fieldset-help">
          Configurare separată de roluri, accesul actual și apartenențele organizaționale.
          Scope-urile definesc aria managerială; în această etapă nu schimbă permisiunile
          operaționale. Apartenența organizațională nu acordă autoritate managerială.
        </p>
      </div>
      {executive ? <p className="muted">Executive Manager nu are nevoie de scope-uri.</p> : null}
      {!executive && !canSpecific && !canLocationWide ? (
        <p className="muted">
          Rol incompatibil: configurarea este disponibilă numai pentru Division Manager și Location
          Manager. Department Manager nu este activat încă.
        </p>
      ) : null}
      {!user.active ? (
        <p className="muted">
          Utilizator inactiv. Scope-urile existente pot fi dezactivate, dar nu create sau
          reactivate.
        </p>
      ) : null}
      {contextDirty ? (
        <p className="muted">
          Salvează mai întâi modificările rolurilor, locațiilor sau stării utilizatorului.
        </p>
      ) : null}
      {loading ? <p role="status">Se încarcă autoritatea managerială…</p> : null}
      {listError ? (
        <p className="error" role="alert">
          {listError}
        </p>
      ) : null}
      {catalogError ? (
        <p className="error" role="alert">
          {catalogError}
        </p>
      ) : null}
      {listError || catalogError || actionError || contextStale ? (
        <button
          className="secondary compact"
          type="button"
          disabled={loading || pending !== null || userPending}
          onClick={() => void retry()}
        >
          Reîncarcă autoritatea managerială
        </button>
      ) : null}

      {!loading && !listError && scopes.length === 0 ? (
        <p className="muted">Nu există autoritate managerială configurată.</p>
      ) : null}
      <div className="management-scope-list">
        {scopes.map((scope) => {
          const problem = activationProblem(user, scope, catalog);
          return (
            <article className="management-scope-card" key={scope.id}>
              <div className="management-scope-details">
                <strong>
                  {scope.locationCode} — {scope.locationName}
                </strong>
                <span>
                  {scope.divisionId === null
                    ? "Toată locația"
                    : `${scope.divisionCode} — ${scope.divisionName}`}
                </span>
                <span className={`user-status ${scope.active ? "active" : ""}`}>
                  {scope.active ? "Activ" : "Inactiv"}
                </span>
                {!scope.active && problem ? (
                  <small>Reactivare indisponibilă — {problem}</small>
                ) : null}
              </div>
              <button
                type="button"
                className="secondary compact"
                disabled={disabled || (!scope.active && Boolean(problem))}
                onClick={() => {
                  if (!scope.active && problem) return;
                  void mutate(scope.id, () =>
                    scope.active
                      ? deactivateAdminUserManagementScope(token, user.id, scope.id)
                      : activateAdminUserManagementScope(token, user.id, scope.id),
                  );
                }}
              >
                {pending === scope.id
                  ? "Se actualizează…"
                  : scope.active
                    ? "Dezactivează"
                    : "Reactivează"}
              </button>
            </article>
          );
        })}
      </div>

      {canSpecific || canLocationWide ? (
        <fieldset className="access-fieldset management-scope-create" disabled={activationDisabled}>
          <legend>Adaugă autoritate managerială</legend>
          <div className="management-scope-fields">
            {canSpecific && canLocationWide ? (
              <label>
                Tip de autoritate
                <select
                  value={scopeType}
                  onChange={(event) => {
                    setRequestedType(event.target.value === "location" ? "location" : "specific");
                    setDivisionId("");
                  }}
                >
                  <option value="specific">Locație + Divizie</option>
                  <option value="location">Toată locația</option>
                </select>
              </label>
            ) : null}
            <label>
              Locație managerială
              <select
                value={locationId}
                onChange={(event) => {
                  setLocationId(event.target.value);
                  setDivisionId("");
                }}
              >
                <option value="">Selectează locația</option>
                {availableLocations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.code} — {location.name}
                  </option>
                ))}
              </select>
            </label>
            {scopeType === "specific" ? (
              <label>
                Divizie managerială
                <select
                  value={divisionId}
                  disabled={activationDisabled || !locationId}
                  onChange={(event) => setDivisionId(event.target.value)}
                >
                  <option value="">Selectează divizia</option>
                  {availableDivisions.map((division) => (
                    <option key={division.id} value={division.id}>
                      {division.code} — {division.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="muted">Toată locația — fără divizie specifică.</p>
            )}
          </div>
          {!loading && catalog && availableLocations.length === 0 ? (
            <p className="muted">Nu există locații active în accesul actual.</p>
          ) : null}
          {scopeType === "specific" && locationId && catalog && availableDivisions.length === 0 ? (
            <p className="muted">Nu există divizii active asociate acestei locații.</p>
          ) : null}
          {duplicate ? (
            <p className="muted">
              {duplicate.active
                ? "Scope-ul este deja activ."
                : "Scope-ul există deja. Reactivează înregistrarea inactivă din listă."}
            </p>
          ) : null}
          <button
            type="button"
            className="primary compact"
            disabled={
              activationDisabled ||
              Boolean(duplicate) ||
              Boolean(activationProblem(user, selectedScope, catalog))
            }
            onClick={create}
          >
            {pending === "create" ? "Se creează…" : "Adaugă scope"}
          </button>
        </fieldset>
      ) : null}
      {actionError ? (
        <p className="error" role="alert">
          {actionError}
        </p>
      ) : null}
      {success ? (
        <p className="success" role="status">
          {success}
        </p>
      ) : null}
    </section>
  );
}
