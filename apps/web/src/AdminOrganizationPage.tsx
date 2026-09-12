import type { AdminDivisionDto, AdminLocationDto, LocationDivisionDto } from "@barrels/contracts";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  activateAdminDivision,
  activateAdminLocation,
  activateAdminLocationDivision,
  createAdminDivision,
  createAdminLocation,
  createAdminLocationDivision,
  deactivateAdminDivision,
  deactivateAdminLocation,
  deactivateAdminLocationDivision,
  listAdminDivisions,
  listAdminLocationDivisions,
  listAdminLocations,
  updateAdminDivision,
  updateAdminLocation,
} from "./api";
import { useAuth } from "./auth";
import { SetupGuidance } from "./SetupGuidance";
import { useSessionRequestGuard } from "./useSessionRequestGuard";

type CatalogEntity = AdminDivisionDto | AdminLocationDto;
type OrganizationSection = "divisions" | "locations";
type CatalogRequestCurrent = () => boolean;
type Editor<T extends CatalogEntity> = { entity?: T; mode: "create" | "edit" };

interface CatalogFormProps {
  code: string;
  entityLabel: "divizie" | "locație";
  editing: boolean;
  name: string;
  pending: boolean;
  onCancel(): void;
  onCodeChange(value: string): void;
  onNameChange(value: string): void;
  onSubmit(event: FormEvent): void;
}

const DEACTIVATE_LOCATION_CONFIRMATION =
  "Sigur vrei să dezactivezi această locație? Locația nu va mai putea fi folosită pentru configurări noi cât timp este inactivă. Datele și relațiile existente sunt păstrate.";
const DEACTIVATE_DIVISION_CONFIRMATION =
  "Divizia va rămâne în istoricul existent, dar asocierile sale nu vor mai putea fi modificate cât timp este inactivă.";

const staleCatalogCodes = new Set([
  "catalog_state_conflict",
  "division_not_found",
  "location_not_found",
  "mapping_already_active",
  "mapping_already_inactive",
  "mapping_inactive_exists",
  "mapping_parent_inactive",
]);

export function normalizeOrganizationCode(value: string): string {
  return value.trim().toUpperCase();
}

export function findLocationDivisionMapping(
  mappings: LocationDivisionDto[],
  divisionId: string,
  locationId: string,
): LocationDivisionDto | undefined {
  return mappings.find(
    (mapping) => mapping.divisionId === divisionId && mapping.locationId === locationId,
  );
}

export function organizationErrorMessage(error: unknown): string {
  const stableCode = error instanceof ApiError ? error.stableCode : undefined;
  const mapped: Record<string, string> = {
    catalog_state_conflict:
      "Starea catalogului s-a schimbat între timp. Catalogul a fost reîncărcat.",
    division_code_conflict: "Există deja o divizie cu acest cod.",
    division_not_found: "Divizia nu mai este disponibilă. Catalogul a fost reîncărcat.",
    location_code_conflict: "Există deja o locație cu acest cod.",
    location_not_found: "Locația nu mai este disponibilă. Catalogul a fost reîncărcat.",
    mapping_already_active: "Locația este deja asociată. Catalogul a fost reîncărcat.",
    mapping_already_inactive: "Asocierea este deja inactivă. Catalogul a fost reîncărcat.",
    mapping_inactive_exists:
      "Asocierea există deja, dar este inactivă. Catalogul a fost reîncărcat.",
    mapping_parent_inactive:
      "Asocierea nu poate fi modificată deoarece locația sau divizia este inactivă. Catalogul a fost reîncărcat.",
  };
  if (stableCode && mapped[stableCode]) return mapped[stableCode];
  return error instanceof Error ? error.message : "Operațiunea nu a putut fi finalizată.";
}

function sortCatalog<T extends CatalogEntity>(entities: T[]): T[] {
  return [...entities].sort(
    (left, right) =>
      left.code.localeCompare(right.code, "ro") ||
      left.name.localeCompare(right.name, "ro") ||
      left.id.localeCompare(right.id),
  );
}

function replaceCatalogEntity<T extends CatalogEntity>(entities: T[], saved: T): T[] {
  const exists = entities.some((entity) => entity.id === saved.id);
  return sortCatalog(
    exists
      ? entities.map((entity) => (entity.id === saved.id ? saved : entity))
      : [...entities, saved],
  );
}

function replaceMapping(
  mappings: LocationDivisionDto[],
  saved: LocationDivisionDto,
): LocationDivisionDto[] {
  return mappings.some((mapping) => mapping.id === saved.id)
    ? mappings.map((mapping) => (mapping.id === saved.id ? saved : mapping))
    : [...mappings, saved];
}

function CatalogForm({
  code,
  editing,
  entityLabel,
  name,
  onCancel,
  onCodeChange,
  onNameChange,
  onSubmit,
  pending,
}: CatalogFormProps): React.JSX.Element {
  return (
    <form className="admin-user-form organization-form" onSubmit={onSubmit}>
      <div className="section-heading">
        <div>
          <p className="eyebrow">{editing ? "EDITARE" : "ÎNREGISTRARE NOUĂ"}</p>
          <h2>{editing ? `Editează ${entityLabel}` : `Adaugă ${entityLabel}`}</h2>
        </div>
        <button className="secondary compact" onClick={onCancel} type="button">
          Anulează
        </button>
      </div>
      <div className="admin-fields">
        <label>
          Cod
          <input
            aria-label={`Cod ${entityLabel}`}
            autoComplete="off"
            maxLength={64}
            name={`${entityLabel}-code`}
            onBlur={() => onCodeChange(normalizeOrganizationCode(code))}
            onChange={(event) => onCodeChange(event.target.value.toUpperCase())}
            pattern="[A-Z][A-Z0-9_]{0,63}"
            readOnly={editing}
            required
            value={code}
          />
          <small>Cod intern stabil, nu poate fi schimbat ulterior.</small>
        </label>
        <label>
          Nume
          <input
            aria-label={`Nume ${entityLabel}`}
            autoComplete="off"
            maxLength={160}
            name={`${entityLabel}-name`}
            onChange={(event) => onNameChange(event.target.value)}
            required
            value={name}
          />
        </label>
      </div>
      <button className="primary compact" disabled={pending} type="submit">
        {pending ? "Se salvează…" : "Salvează"}
      </button>
    </form>
  );
}

function StatusBadge({ active }: { active: boolean }): React.JSX.Element {
  return (
    <span className={`user-status ${active ? "active" : ""}`}>
      {active ? "Activă" : "Inactivă"}
    </span>
  );
}

export function AdminOrganizationPage(): React.JSX.Element {
  const auth = useAuth();
  const { context, begin } = useSessionRequestGuard();
  const [section, setSection] = useState<OrganizationSection>("locations");
  const [showInactiveLocations, setShowInactiveLocations] = useState(false);
  const [locations, setLocations] = useState<AdminLocationDto[]>([]);
  const [divisions, setDivisions] = useState<AdminDivisionDto[]>([]);
  const [mappings, setMappings] = useState<LocationDivisionDto[]>([]);
  const [locationEditor, setLocationEditor] = useState<Editor<AdminLocationDto> | null>(null);
  const [divisionEditor, setDivisionEditor] = useState<Editor<AdminDivisionDto> | null>(null);
  const [locationCode, setLocationCode] = useState("");
  const [locationName, setLocationName] = useState("");
  const [divisionCode, setDivisionCode] = useState("");
  const [divisionName, setDivisionName] = useState("");
  const [catalogLoad, setCatalogLoad] = useState<{
    context: object; status: "loading" | "ready" | "error"; error?: string;
  }>();
  const currentLoad = catalogLoad?.context === context ? catalogLoad : undefined;
  const loading = !currentLoad || currentLoad.status === "loading";
  const loadError = currentLoad?.status === "error" ? currentLoad.error : "";
  const catalogReady = currentLoad?.status === "ready";
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const catalogRequest = useRef<CatalogRequestCurrent>(() => false);

  const loadCatalog = useCallback(
    async (expected?: CatalogRequestCurrent): Promise<CatalogRequestCurrent | null> => {
      // Recovery must prove eligibility before begin() can supersede a newer read.
      if (expected && !expected()) return null;
      const current = begin();
      catalogRequest.current = current;
      // The accepted read owns loading; superseded mutations must not finalize it.
      setPendingKey(null);
      setError("");
      setSuccess("");
      setCatalogLoad({ context, status: "loading" });
      if (!auth.token) return null;
      try {
        const [nextLocations, nextDivisions, nextMappings] = await Promise.all([
          listAdminLocations(auth.token),
          listAdminDivisions(auth.token),
          listAdminLocationDivisions(auth.token),
        ]);
        if (!current()) return null;
        setLocations(nextLocations);
        setDivisions(nextDivisions);
        setMappings(nextMappings);
        setCatalogLoad({ context, status: "ready" });
        return current;
      } catch (caught) {
        if (!current()) return null;
        setCatalogLoad({ context, status: "error", error: caught instanceof Error
            ? caught.message
            : "Catalogul de organizare nu a putut fi încărcat." });
        return null;
      }
    },
    [auth.token, begin, context],
  );

  useEffect(() => {
    setShowInactiveLocations(false);
    void loadCatalog();
  }, [loadCatalog]);

  async function runMutation<T>(
    key: string,
    action: () => Promise<T>,
    apply: (saved: T) => void,
    successMessage: string,
    refreshOnConflict = false,
  ): Promise<void> {
    // Capture the read epoch at mutation start, including its opaque session context.
    const current = catalogRequest.current;
    if (!catalogReady || !current()) return;
    setPendingKey(key);
    setError("");
    setSuccess("");
    try {
      const saved = await action();
      if (!current()) return;
      apply(saved);
      setSuccess(successMessage);
    } catch (caught) {
      if (!current()) return;
      if (
        refreshOnConflict &&
        caught instanceof ApiError &&
        caught.stableCode &&
        staleCatalogCodes.has(caught.stableCode)
      ) {
        const recovered = await loadCatalog(current);
        if (recovered?.()) setError(organizationErrorMessage(caught));
        return;
      }
      setError(organizationErrorMessage(caught));
    } finally {
      if (current()) setPendingKey((pending) => pending === key ? null : pending);
    }
  }

  function openLocationCreate(): void {
    setLocationEditor({ mode: "create" });
    setLocationCode("");
    setLocationName("");
    setError("");
    setSuccess("");
  }

  function openLocationEdit(location: AdminLocationDto): void {
    setLocationEditor({ entity: location, mode: "edit" });
    setLocationCode(location.code);
    setLocationName(location.name);
    setError("");
    setSuccess("");
  }

  function closeLocationEditor(): void {
    setLocationEditor(null);
    setLocationCode("");
    setLocationName("");
  }

  async function saveLocation(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!auth.token || !locationEditor) return;
    const code = normalizeOrganizationCode(locationCode);
    const name = locationName.trim();
    const editing = locationEditor.mode === "edit" && locationEditor.entity;
    await runMutation(
      "location-save",
      () =>
        editing
          ? updateAdminLocation(auth.token ?? "", editing.id, { name })
          : createAdminLocation(auth.token ?? "", { code, name }),
      (saved) => {
        setLocations((current) => replaceCatalogEntity(current, saved));
        closeLocationEditor();
      },
      editing ? "Locația a fost actualizată." : "Locația a fost adăugată.",
      true,
    );
  }

  function changeLocationLifecycle(location: AdminLocationDto): void {
    if (!auth.token) return;
    if (location.active && !window.confirm(DEACTIVATE_LOCATION_CONFIRMATION)) return;
    const action = location.active ? deactivateAdminLocation : activateAdminLocation;
    void runMutation(
      `location-lifecycle-${location.id}`,
      () => action(auth.token ?? "", location.id),
      (saved) => setLocations((current) => replaceCatalogEntity(current, saved)),
      location.active ? "Locația a fost dezactivată." : "Locația a fost reactivată.",
      true,
    );
  }

  function openDivisionCreate(): void {
    setDivisionEditor({ mode: "create" });
    setDivisionCode("");
    setDivisionName("");
    setError("");
    setSuccess("");
  }

  function openDivisionEdit(division: AdminDivisionDto): void {
    setDivisionEditor({ entity: division, mode: "edit" });
    setDivisionCode(division.code);
    setDivisionName(division.name);
    setError("");
    setSuccess("");
  }

  function closeDivisionEditor(): void {
    setDivisionEditor(null);
    setDivisionCode("");
    setDivisionName("");
  }

  async function saveDivision(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!auth.token || !divisionEditor) return;
    const code = normalizeOrganizationCode(divisionCode);
    const name = divisionName.trim();
    const editing = divisionEditor.mode === "edit" && divisionEditor.entity;
    await runMutation(
      "division-save",
      () =>
        editing
          ? updateAdminDivision(auth.token ?? "", editing.id, { name })
          : createAdminDivision(auth.token ?? "", { code, name }),
      (saved) => {
        setDivisions((current) => replaceCatalogEntity(current, saved));
        closeDivisionEditor();
      },
      editing ? "Divizia a fost actualizată." : "Divizia a fost adăugată.",
      true,
    );
  }

  function changeDivisionLifecycle(division: AdminDivisionDto): void {
    if (!auth.token) return;
    if (division.active && !window.confirm(DEACTIVATE_DIVISION_CONFIRMATION)) return;
    const action = division.active ? deactivateAdminDivision : activateAdminDivision;
    void runMutation(
      `division-lifecycle-${division.id}`,
      () => action(auth.token ?? "", division.id),
      (saved) => setDivisions((current) => replaceCatalogEntity(current, saved)),
      division.active ? "Divizia a fost dezactivată." : "Divizia a fost reactivată.",
      true,
    );
  }

  function changeMapping(division: AdminDivisionDto, location: AdminLocationDto): void {
    if (!auth.token || !division.active || !location.active) return;
    const existing = findLocationDivisionMapping(mappings, division.id, location.id);
    const key = `mapping-${division.id}-${location.id}`;
    if (existing?.active) {
      void runMutation(
        key,
        () => deactivateAdminLocationDivision(auth.token ?? "", existing.id),
        (saved) => setMappings((current) => replaceMapping(current, saved)),
        "Locația a fost eliminată din divizie.",
        true,
      );
      return;
    }
    if (existing) {
      void runMutation(
        key,
        () => activateAdminLocationDivision(auth.token ?? "", existing.id),
        (saved) => setMappings((current) => replaceMapping(current, saved)),
        "Locația a fost reactivată pentru divizie.",
        true,
      );
      return;
    }
    void runMutation(
      key,
      () =>
        createAdminLocationDivision(auth.token ?? "", {
          divisionId: division.id,
          locationId: location.id,
        }),
      (saved) => setMappings((current) => replaceMapping(current, saved)),
      "Locația a fost asociată diviziei.",
      true,
    );
  }

  function renderLocation(location: AdminLocationDto): React.JSX.Element {
    const editing =
      locationEditor?.mode === "edit" && locationEditor.entity?.id === location.id;
    return (
      <article
        className={`organization-card ${location.active ? "" : "inactive"} ${editing ? "editing" : ""}`}
        key={location.id}
      >
        <div className="user-card-heading">
          <div>
            <StatusBadge active={location.active} />
            <h3>{location.name}</h3>
            <p className="catalog-code">Cod: {location.code}</p>
          </div>
          <div className="action-row">
            <button
              className="secondary compact"
              onClick={() => openLocationEdit(location)}
              type="button"
            >
              Editează
            </button>
            <button
              className="secondary compact"
              disabled={pendingKey === `location-lifecycle-${location.id}`}
              onClick={() => changeLocationLifecycle(location)}
              type="button"
            >
              {location.active ? "Dezactivează" : "Reactivează"}
            </button>
          </div>
        </div>
        {editing ? (
          <CatalogForm
            code={locationCode}
            editing
            entityLabel="locație"
            name={locationName}
            onCancel={closeLocationEditor}
            onCodeChange={setLocationCode}
            onNameChange={setLocationName}
            onSubmit={(event) => void saveLocation(event)}
            pending={pendingKey === "location-save"}
          />
        ) : null}
      </article>
    );
  }

  const activeLocations = locations.filter((location) => location.active);
  const inactiveLocations = locations.filter((location) => !location.active);

  const locationCreateForm =
    locationEditor?.mode === "create" ? (
      <CatalogForm
        code={locationCode}
        editing={false}
        entityLabel="locație"
        name={locationName}
        onCancel={closeLocationEditor}
        onCodeChange={setLocationCode}
        onNameChange={setLocationName}
        onSubmit={(event) => void saveLocation(event)}
        pending={pendingKey === "location-save"}
      />
    ) : null;

  const divisionCreateForm =
    divisionEditor?.mode === "create" ? (
      <CatalogForm
        code={divisionCode}
        editing={false}
        entityLabel="divizie"
        name={divisionName}
        onCancel={closeDivisionEditor}
        onCodeChange={setDivisionCode}
        onNameChange={setDivisionName}
        onSubmit={(event) => void saveDivision(event)}
        pending={pendingKey === "division-save"}
      />
    ) : null;

  return (
    <section className="admin-page organization-page">
      <div className="admin-heading">
        <div>
          <p className="eyebrow">ADMINISTRARE</p>
          <h1>Organizare</h1>
          <p className="muted">Locații, divizii și aria lor de operare.</p>
        </div>
      </div>

      <div aria-label="Secțiuni organizare" className="organization-tabs" role="tablist">
        <button
          aria-selected={section === "locations"}
          className={section === "locations" ? "active" : ""}
          onClick={() => setSection("locations")}
          role="tab"
          type="button"
        >
          Locații
        </button>
        <button
          aria-selected={section === "divisions"}
          className={section === "divisions" ? "active" : ""}
          onClick={() => setSection("divisions")}
          role="tab"
          type="button"
        >
          Divizii
        </button>
      </div>

      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      {success ? (
        <p className="success" role="status">
          {success}
        </p>
      ) : null}

      {loading ? <p className="muted">Se încarcă organizarea…</p> : null}
      {!loading && loadError ? (
        <div className="empty organization-load-error" role="alert">
          <p>{loadError}</p>
          <button className="secondary compact" onClick={() => void loadCatalog()} type="button">
            Încearcă din nou
          </button>
        </div>
      ) : null}

      {catalogReady && section === "locations" ? (
        <div className="organization-section" role="tabpanel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">CATALOG</p>
              <h2>Locații</h2>
            </div>
            {locations.length > 0 || locationEditor ? <button className="primary compact" onClick={openLocationCreate} type="button">
              Adaugă locație
            </button> : null}
          </div>
          {locationCreateForm}
          {locations.length === 0 && !locationEditor ? (
            <SetupGuidance title="Nu există încă locații">
              <p>Adaugă prima locație pentru a începe configurarea organizației.</p>
              <button className="primary compact" onClick={openLocationCreate} type="button">Adaugă locație</button>
            </SetupGuidance>
          ) : null}
          {locations.length > 0 && divisions.length === 0 ? (
            <SetupGuidance title="Continuă cu diviziile">
              <p>Adaugă diviziile în care va lucra echipa.</p>
              <button className="secondary compact" type="button" onClick={() => setSection("divisions")}>Deschide diviziile</button>
            </SetupGuidance>
          ) : null}
          {locations.length > 0 && activeLocations.length === 0 ? (
            <p className="muted">Nu există locații active.</p>
          ) : null}
          <div className="organization-card-list">
            {activeLocations.map(renderLocation)}
          </div>
          {inactiveLocations.length > 0 ? (
            <div className="organization-section">
              <button
                aria-controls="inactive-locations"
                aria-expanded={showInactiveLocations}
                className="secondary compact organization-inactive-toggle"
                onClick={() => setShowInactiveLocations((visible) => !visible)}
                type="button"
              >
                {showInactiveLocations ? "Ascunde locațiile inactive" : "Arată locațiile inactive"} ({inactiveLocations.length})
              </button>
              <div className="organization-card-list" id="inactive-locations">
                {showInactiveLocations ? inactiveLocations.map(renderLocation) : null}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {catalogReady && section === "divisions" ? (
        <div className="organization-section" role="tabpanel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">STRUCTURĂ</p>
              <h2>Divizii</h2>
            </div>
            <button className="primary compact" onClick={openDivisionCreate} type="button">
              Adaugă divizie
            </button>
          </div>
          {divisionCreateForm}
          {!divisions.length && divisionEditor?.mode !== "create" ? (
            <div className="empty organization-empty">
              <p>Nu există încă divizii.</p>
              <p>Adaugă diviziile în care va lucra echipa. După creare, asociază fiecare divizie cu locațiile potrivite.</p>
              <button className="primary compact" onClick={openDivisionCreate} type="button">
                Adaugă prima divizie
              </button>
            </div>
          ) : null}
          <div className="organization-card-list">
            {divisions.map((division) => {
              const editing =
                divisionEditor?.mode === "edit" && divisionEditor.entity?.id === division.id;
              return (
                <article
                  className={`organization-card ${division.active ? "" : "inactive"} ${editing ? "editing" : ""}`}
                  key={division.id}
                >
                  <div className="user-card-heading">
                    <div>
                      <StatusBadge active={division.active} />
                      <h3>{division.name}</h3>
                      <p className="catalog-code">Cod: {division.code}</p>
                    </div>
                    <div className="action-row">
                      <button
                        className="secondary compact"
                        onClick={() => openDivisionEdit(division)}
                        type="button"
                      >
                        Editează
                      </button>
                      <button
                        className="secondary compact"
                        disabled={pendingKey === `division-lifecycle-${division.id}`}
                        onClick={() => changeDivisionLifecycle(division)}
                        type="button"
                      >
                        {division.active ? "Dezactivează" : "Reactivează"}
                      </button>
                    </div>
                  </div>
                  {editing ? (
                    <CatalogForm
                      code={divisionCode}
                      editing
                      entityLabel="divizie"
                      name={divisionName}
                      onCancel={closeDivisionEditor}
                      onCodeChange={setDivisionCode}
                      onNameChange={setDivisionName}
                      onSubmit={(event) => void saveDivision(event)}
                      pending={pendingKey === "division-save"}
                    />
                  ) : null}
                  <fieldset className="access-fieldset mapping-fieldset">
                    <legend>Locații</legend>
                    {division.active && locations.some((location) => location.active) &&
                    !mappings.some((mapping) => mapping.divisionId === division.id && mapping.active &&
                      locations.some((location) => location.id === mapping.locationId && location.active)) ? (
                      <SetupGuidance title="Alege locațiile acestei divizii">
                        <p>Bifează locațiile în care lucrează divizia.</p>
                      </SetupGuidance>
                    ) : null}
                    {!locations.length ? (
                      <p className="muted">Nu există locații disponibile.</p>
                    ) : (
                      <div className="mapping-list">
                        {locations.map((location) => {
                          const mapping = findLocationDivisionMapping(
                            mappings,
                            division.id,
                            location.id,
                          );
                          const disabled =
                            !division.active ||
                            !location.active ||
                            pendingKey === `mapping-${division.id}-${location.id}`;
                          return (
                            <label
                              className={`choice mapping-choice ${disabled ? "disabled" : ""}`}
                              key={location.id}
                            >
                              <input
                                aria-label={`${location.name} pentru ${division.name}`}
                                checked={mapping?.active === true}
                                disabled={disabled}
                                onChange={() => changeMapping(division, location)}
                                type="checkbox"
                              />
                              <span>
                                <strong>{location.name}</strong>
                                <small>
                                  {location.code}
                                  {!location.active
                                    ? " · Locație inactivă"
                                    : mapping && !mapping.active
                                      ? " · Asociere inactivă"
                                      : mapping?.active
                                        ? " · Asociată"
                                        : " · Neasociată"}
                                </small>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                    {!division.active ? (
                      <p className="muted mapping-disabled-note">
                        Reactivează divizia pentru a modifica locațiile asociate.
                      </p>
                    ) : null}
                  </fieldset>
                </article>
              );
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
}
