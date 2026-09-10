import type { AdminUserAccessStateDto, RoleCode } from "@barrels/contracts";
import { Link } from "react-router-dom";
import { SetupGuidance } from "./SetupGuidance";
import {
  type AccessCatalog,
  type AccessCollection,
  type AccessDraft,
  type AccessPair,
  type AccessType,
  accessTypes,
  accessRoleLabels,
  changeAccessType,
  desiredAccess,
  divisionLabel,
  functionalRoles,
  locationLabel,
  pairContextActive,
  pairKey,
  pairSelectionProblem,
} from "./admin-user-access-model";

const toggle = <T,>(values: T[], value: T): T[] =>
  values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
interface Props {
  draft: AccessDraft;
  catalog: AccessCatalog;
  snapshot: AdminUserAccessStateDto | null;
  active: boolean;
  onChange: (draft: AccessDraft) => void;
}

// Controlled local fields only. No API calls or independently loaded relationship state.
export function AdminUserAccessEditor({
  draft,
  catalog,
  snapshot,
  active,
  onChange,
}: Props): React.JSX.Element {
  const desired = desiredAccess(draft);
  const validLocations = draft.locationIds.length > 0 && draft.locationIds.every((id) =>
    catalog.locations.some((location) => location.id === id && location.active));
  const usableDivision = catalog.divisions.some((division) => division.active &&
    (draft.mode === "simple" ? draft.locationIds.every((locationId) =>
      pairContextActive({ locationId, divisionId: division.id }, catalog)) :
      draft.locationIds.some((locationId) => pairContextActive({ locationId, divisionId: division.id }, catalog))));
  const visibleLocations = [
    ...new Set([
      ...catalog.locations.filter((row) => row.active).map((row) => row.id),
      ...draft.locationIds,
      ...(snapshot?.locationIds ?? []),
    ]),
  ];
  const setRoles = (role: RoleCode) => onChange({ ...draft, roles: toggle(draft.roles, role) });
  function relationshipChoices(collection: AccessCollection): React.JSX.Element | null {
    const stored = snapshot?.accessConfiguration[collection] ?? [];
    const options = new Map<string, AccessPair>();
    const offerNew = (pair: AccessPair) => {
      if (
        collection === "memberships" ||
        !pairSelectionProblem(pair, collection, draft, catalog, active, snapshot)
      )
        options.set(pairKey(pair), pair);
    };
    for (const mapping of catalog.mappings) {
      if (draft.locationIds.includes(mapping.locationId) && pairContextActive(mapping, catalog))
        offerNew({
          locationId: mapping.locationId,
          divisionId: mapping.divisionId,
        });
    }
    if (collection === "managementScopes") {
      for (const locationId of draft.locationIds) {
        const pair = { locationId, divisionId: null };
        if (pairContextActive(pair, catalog)) offerNew(pair);
      }
    }
    // Filtering new choices must never hide stored history or remove local selections.
    for (const row of [...stored, ...desired[collection]])
      options.set(pairKey(row), { locationId: row.locationId, divisionId: row.divisionId });
    if (collection === "managementScopes" && !options.size) return null;
    const title =
      collection === "memberships"
        ? "Atribuiri de lucru — poate primi taskuri"
        : "Autoritate managerială";
    return (
      <fieldset className="access-fieldset">
        <legend>{title}</legend>
        <p className="fieldset-help">
          {collection === "memberships"
            ? "Alege unde poate primi taskuri. Selectează locația și divizia în care va lucra utilizatorul."
            : "Configurează autoritatea managerială. Alege aria pe care o poate administra. Autoritatea managerială este separată de atribuirea taskurilor."}
        </p>
        <p className="fieldset-help">
          Bifează accesul dorit. Modificările se aplică numai la salvarea formularului.
        </p>
        <div className="admin-access-pairs">
          {[...options.values()]
            .sort((a, b) => pairKey(a).localeCompare(pairKey(b)))
            .map((pair) => {
              const key = pairKey(pair);
              const checked = desired[collection].some((row) => pairKey(row) === key);
              const original = stored.find((row) => pairKey(row) === key);
              const problem = pairSelectionProblem(
                pair,
                collection,
                draft,
                catalog,
                active,
                snapshot,
              );
              const contextInactive = !active || !pairContextActive(pair, catalog);
              return (
                <label
                  className={`choice admin-access-pair ${original && !original.active ? "access-history" : ""}`}
                  key={key}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!checked && Boolean(problem)}
                    aria-label={`${collection === "memberships" ? "Taskuri" : "Autoritate"}: ${locationLabel(pair.locationId, catalog)} — ${divisionLabel(pair.divisionId, catalog)}`}
                    onChange={() => {
                      const next = checked
                        ? desired[collection].filter((row) => pairKey(row) !== key)
                        : [...desired[collection], pair];
                      onChange({ ...draft, advanced: { ...desired, [collection]: next } });
                    }}
                  />
                  <span>
                    <strong>
                      {locationLabel(pair.locationId, catalog)} —{" "}
                      {divisionLabel(pair.divisionId, catalog)}
                    </strong>
                    {original ? <small>Configurație existentă</small> : null}
                    <small>
                      {original?.active && contextInactive
                        ? "Acces istoric activ, fără efect în contextul inactiv"
                        : original && !original.active
                          ? checked
                            ? "Reactivare la salvare"
                            : "Istoric inactiv — nu este selectat"
                          : checked
                            ? "Inclus la salvare"
                            : "Neinclus"}
                    </small>
                    {problem ? <small>{problem}</small> : null}
                  </span>
                </label>
              );
            })}
          {!options.size ? (
            <p className="muted">Nu există opțiuni pentru locațiile alese.</p>
          ) : null}
        </div>
      </fieldset>
    );
  }
  return (
    <>
      <fieldset className="access-fieldset">
        <legend>Tip de acces</legend>
        {draft.mode === "simple" ? (
          <div className="choice-grid">
            {(Object.entries(accessTypes) as [AccessType, string][]).map(([type, label]) => (
              <label className="choice" key={type}>
                <input
                  type="radio"
                  name="admin-access-type"
                  checked={draft.type === type}
                  onChange={() => onChange(changeAccessType(draft, type))}
                />
                {label}
              </label>
            ))}
          </div>
        ) : (
          <>
            <h3>Setări avansate de acces</h3>
            <p className="fieldset-help">
              Acest utilizator are o configurație de acces personalizată și se editează în Setări
              avansate.
            </p>
            <div className="choice-grid">
              {(Object.entries(accessRoleLabels) as [RoleCode, string][])
                .filter(([role]) => !functionalRoles[role])
                .map(([role, label]) => (
                  <label className="choice" key={role}>
                    <input
                      type="checkbox"
                      checked={draft.roles.includes(role)}
                      onChange={() => setRoles(role)}
                    />
                    {label}
                  </label>
                ))}
            </div>
          </>
        )}
        {draft.mode === "simple" ? (
          <button
            type="button"
            className="secondary compact access-mode-button"
            onClick={() => onChange({ ...draft, mode: "advanced", advanced: desired })}
          >
            Setări avansate de acces
          </button>
        ) : null}
      </fieldset>
      <fieldset className="access-fieldset">
        <legend>
          {draft.mode === "simple" &&
          (draft.type === "DIVISION_MANAGER" || draft.type === "LOCATION_MANAGER")
            ? "Locații administrate"
            : "Locații în care lucrează / are acces"}
        </legend>
        <div className="choice-grid">
          {visibleLocations.map((id) => (
            <label className="choice" key={id}>
              <input
                type="checkbox"
                aria-label={`Locație: ${locationLabel(id, catalog)}`}
                checked={draft.locationIds.includes(id)}
                disabled={
                  !draft.locationIds.includes(id) &&
                  !snapshot?.locationIds.includes(id) &&
                  !catalog.locations.some((row) => row.id === id && row.active)
                }
                onChange={() => onChange({ ...draft, locationIds: toggle(draft.locationIds, id) })}
              />
              {locationLabel(id, catalog)}
            </label>
          ))}
        </div>
      </fieldset>
      {draft.mode === "simple" && (draft.type === "STAFF" || draft.type === "DIVISION_MANAGER") ? (
        <fieldset className="access-fieldset">
          <legend>
            {draft.type === "STAFF" ? "Divizii în care lucrează" : "Divizia administrată"}
          </legend>
          <p className="fieldset-help">
            Divizia trebuie să fie disponibilă în toate locațiile selectate.
          </p>
          {draft.type === "STAFF" ? (
            <p className="fieldset-help">Alege unde poate primi taskuri. Selectează locația și divizia în care va lucra utilizatorul.</p>
          ) : null}
          <div className="choice-grid">
            {catalog.divisions
              .filter((row) => row.active || draft.divisionIds.includes(row.id))
              .map((division) => {
                const available =
                  draft.locationIds.length > 0 &&
                  draft.locationIds.every((locationId) =>
                    pairContextActive({ locationId, divisionId: division.id }, catalog),
                  );
                return (
                  <label className="choice" key={division.id}>
                    <input
                      type={draft.type === "STAFF" ? "checkbox" : "radio"}
                      name="admin-access-division"
                      checked={draft.divisionIds.includes(division.id)}
                      disabled={!available && !draft.divisionIds.includes(division.id)}
                      onChange={() =>
                        onChange({
                          ...draft,
                          divisionIds:
                            draft.type === "STAFF"
                              ? toggle(draft.divisionIds, division.id)
                              : [division.id],
                        })
                      }
                    />
                    <span>
                      {divisionLabel(division.id, catalog)}
                      {!available ? <small>Indisponibilă în toate locațiile alese</small> : null}
                    </span>
                  </label>
                );
              })}
          </div>
          {draft.type === "DIVISION_MANAGER" ? (
            <label className="choice access-mode-button">
              <input
                type="checkbox"
                checked={draft.assign}
                onChange={(event) => onChange({ ...draft, assign: event.target.checked })}
              />
              Poate primi taskuri în divizia administrată
            </label>
          ) : !draft.divisionIds.length ? (
            <p className="fieldset-help">
              Fără divizii selectate, utilizatorul nu va primi atribuiri de lucru prin acest
              formular.
            </p>
          ) : null}
        </fieldset>
      ) : null}
      {draft.mode === "simple" && (draft.type === "LOCATION_MANAGER" || draft.type === "DIVISION_MANAGER") ? (
        <p className="fieldset-help">Configurează autoritatea managerială. Alege aria pe care o poate administra. Autoritatea managerială este separată de atribuirea taskurilor.</p>
      ) : null}
      {validLocations && !usableDivision && (draft.mode === "advanced" || draft.type === "STAFF" || draft.type === "DIVISION_MANAGER") ? (
        <SetupGuidance title="Configurează diviziile și asocierile">
          <p>Pentru atribuiri de lucru, divizia trebuie asociată locației selectate.</p>
          <Link className="secondary compact" to="/admin/organization">Deschide organizarea</Link>
        </SetupGuidance>
      ) : null}
      <fieldset className="access-fieldset">
        <legend>Funcții suplimentare</legend>
        <p className="fieldset-help">
          Opționale. Descriu funcția utilizatorului; nu aleg automat divizii sau autoritate
          managerială.
        </p>
        <div className="choice-grid">
          {(Object.entries(functionalRoles) as [RoleCode, string][]).map(([role, label]) => (
            <label className="choice" key={role}>
              <input
                type="checkbox"
                checked={draft.roles.includes(role)}
                onChange={() => setRoles(role)}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      {draft.mode === "advanced" ? (
        <>
          {relationshipChoices("memberships")}
          {relationshipChoices("managementScopes")}
        </>
      ) : null}
      {draft.mode === "simple" &&
      snapshot &&
      [
        ...snapshot.accessConfiguration.memberships,
        ...snapshot.accessConfiguration.managementScopes,
      ].some((row) => !row.active) ? (
        <details className="access-fieldset access-history">
          <summary>Istoric inactiv — fără reactivare automată</summary>
          {(["memberships", "managementScopes"] as const).flatMap((collection) =>
            snapshot.accessConfiguration[collection]
              .filter((row) => !row.active)
              .map((row) => (
                <p key={row.id}>
                  {collection === "memberships" ? "Taskuri" : "Autoritate"}:{" "}
                  {locationLabel(row.locationId, catalog)} —{" "}
                  {divisionLabel(row.divisionId, catalog)} —{" "}
                  {desired[collection].some((pair) => pairKey(pair) === pairKey(row))
                    ? "Reactivare la salvare, conform selecției"
                    : "Rămâne inactiv"}
                </p>
              )),
          )}
          <p>
            Istoricul nu se reactivează automat. Selectarea explicită a accesului îl poate reactiva
            la salvare.
          </p>
        </details>
      ) : null}
    </>
  );
}
