import type { AdminUserAccessStateDto, RoleCode } from "@barrels/contracts";
import { useState } from "react";
import { SetupGuidance } from "./SetupGuidance";
import {
  accessRoleLabels, divisionLabel, locationLabel, pairContextActive, pairKey,
  pairSelectionProblem, relationCollections, relationshipIssueLabels,
  type AccessCatalog, type AccessCollection, type AccessDraft, type AccessPair,
} from "./admin-user-access-model";

interface Props {
  draft: AccessDraft;
  catalog: AccessCatalog;
  snapshot: AdminUserAccessStateDto | null;
  active: boolean;
  onChange: (draft: AccessDraft) => void;
}

const roleGroups: { label: string; roles: RoleCode[] }[] = [
  { label: "Cont", roles: ["STAFF", "EXTERNAL_PARTNER"] },
  { label: "Manageriale", roles: ["DIVISION_MANAGER", "LOCATION_MANAGER", "EXECUTIVE_MANAGER", "DEPARTMENT_MANAGER"] },
  { label: "Funcții", roles: ["ACCOUNTING", "TECHNICAL", "CASHIER", "WAREHOUSE_STAFF", "MARKETING"] },
];

function toggle<T>(values: T[], value: T, enabled: boolean): T[] {
  return enabled ? [...new Set([...values, value])] : values.filter(item => item !== value);
}

function togglePairs<T extends AccessPair>(rows: T[], pairs: T[], enabled: boolean): T[] {
  const keys = new Set(pairs.map(pairKey));
  const retained = rows.filter(row => !keys.has(pairKey(row)));
  return enabled ? [...retained, ...pairs] : retained;
}

export function AdminUserAccessEditor({ draft, catalog, snapshot, active, onChange }: Props) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [rolesOpen, setRolesOpen] = useState(false);
  const [batch, setBatch] = useState<{ divisionId: string; locationIds: string[] } | null>(null);
  const wanted = draft.configuration;
  const localRows = [...wanted.memberships, ...wanted.managementScopes];
  const committed = snapshot?.accessConfiguration;
  const history = relationCollections.flatMap(collection =>
    (committed?.[collection] ?? []).filter(row => !row.active).map(row => ({ collection, row })));
  const locations = [...new Set([
    ...catalog.locations.filter(row => row.active).map(row => row.id), ...draft.locationIds,
    ...(snapshot?.locationIds ?? []), ...localRows.map(row => row.locationId), ...history.map(({ row }) => row.locationId),
  ])];

  function selected(collection: AccessCollection, pair: AccessPair) {
    return wanted[collection].some(row => pairKey(row) === pairKey(pair));
  }
  function changePair(collection: AccessCollection, { locationId, divisionId }: AccessPair, checked: boolean) {
    if (collection === "memberships") {
      if (divisionId === null) return;
      onChange({ ...draft, configuration: {
        ...wanted, memberships: togglePairs(wanted.memberships, [{ locationId, divisionId }], checked),
      } });
    } else {
      onChange({ ...draft, configuration: { ...wanted, managementScopes: togglePairs(wanted.managementScopes, [{ locationId, divisionId }], checked) } });
    }
  }
  function problem(collection: AccessCollection, pair: AccessPair) {
    return pairSelectionProblem(pair, collection, draft, catalog, active, snapshot);
  }
  function groupChoice(collection: AccessCollection, pair: AccessPair, label: string, text?: string) {
    const isSelected = selected(collection, pair);
    const why = !isSelected ? problem(collection, pair) : null;
    return <label className={text ? "admin-check" : "admin-matrix-check"} title={why ?? undefined}>
      <input type="checkbox" aria-label={label} checked={isSelected} disabled={Boolean(why)}
        onChange={event => changePair(collection, pair, event.target.checked)} />
      {text}
    </label>;
  }
  function eligibleLocations(divisionId: string) {
    return draft.locationIds.filter(locationId => {
      const pair = { locationId, divisionId };
      return !selected("managementScopes", pair) && !problem("managementScopes", pair);
    });
  }
  const eligibleDivisions = active && draft.roles.includes("DIVISION_MANAGER") ? catalog.divisions
    .filter(row => row.active && eligibleLocations(row.id).length > 0) : [];
  const canBatch = eligibleDivisions.some(row => eligibleLocations(row.id).length >= 2);
  const batchLocations = batch ? eligibleLocations(batch.divisionId) : [];
  const chosenBatchLocations = batch?.locationIds.filter(id => batchLocations.includes(id)) ?? [];
  function openBatch() {
    const shared = eligibleDivisions.filter(row => draft.locationIds.length > 1 &&
      eligibleLocations(row.id).length === draft.locationIds.length);
    setBatch({ divisionId: shared.length === 1 ? shared[0]!.id : "", locationIds: [] });
    setRolesOpen(false);
  }

  return <section className="admin-panel admin-access-section">
    <h2>Acces și responsabilități</h2>
    <details className="admin-role-box" open={rolesOpen} onToggle={event => setRolesOpen(event.currentTarget.open)}>
      <summary><strong>Roluri și funcții</strong> <small>{draft.roles.map(role => accessRoleLabels[role]).join(" · ")}</small></summary>
      <div className="admin-role-groups">{roleGroups.map(({ label, roles }) => <section key={label}>
        <h3>{label}</h3>
        <div>{roles.map(role => <label className="admin-check" key={role}>
          <input type="checkbox" checked={draft.roles.includes(role)} onChange={event => {
            if (role === "DIVISION_MANAGER" && !event.target.checked) setBatch(null);
            onChange({ ...draft, roles: toggle(draft.roles, role, event.target.checked) });
          }} />{accessRoleLabels[role]}
        </label>)}</div>
      </section>)}</div>
    </details>
    {canBatch && !batch ? <button className="secondary compact admin-batch-toggle" type="button" onClick={openBatch}>
      Aceeași divizie în mai multe locații</button> : null}
    {batch ? <div className="admin-batch-panel">
      <label className="admin-field">Divizia de gestionat<select value={batch.divisionId}
        onChange={event => setBatch({ divisionId: event.target.value, locationIds: [] })}>
        <option value="">Alege divizia</option>
        {eligibleDivisions.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select></label>
      <div className="admin-batch-locations">{batchLocations.map(id => <label className="admin-check" key={id}>
        <input type="checkbox" checked={chosenBatchLocations.includes(id)}
          onChange={event => setBatch({ ...batch, locationIds: toggle(chosenBatchLocations, id, event.target.checked) })} />
        {locationLabel(id, catalog)}
      </label>)}</div>
      <div className="action-row">
        <button type="button" className="primary compact" disabled={!batchLocations.length} onClick={() => {
          const pairs = (chosenBatchLocations.length ? chosenBatchLocations : batchLocations)
            .map(locationId => ({ locationId, divisionId: batch.divisionId }));
          if (pairs.length) onChange({ ...draft, configuration: {
            ...wanted, managementScopes: togglePairs(wanted.managementScopes, pairs, true),
          } });
          setBatch(null);
        }}>{chosenBatchLocations.length ? `Adaugă selecția (${chosenBatchLocations.length})`
          : batchLocations.length > 1 ? `Adaugă în toate (${batchLocations.length})` : "Adaugă responsabilitatea"}</button>
        <button type="button" className="secondary compact" onClick={() => setBatch(null)}>Închide</button>
      </div>
    </div> : null}
    <div className="admin-location-editor">{locations.map(locationId => {
      const loc = catalog.locations.find(row => row.id === locationId);
      const label = locationLabel(locationId, catalog);
      const accessible = draft.locationIds.includes(locationId);
      const open = expanded === locationId;
      const wide = { locationId, divisionId: null };
      const membershipCount = wanted.memberships.filter(row => row.locationId === locationId).length;
      const managedCount = wanted.managementScopes.filter(row => row.locationId === locationId && row.divisionId !== null).length;
      const whole = selected("managementScopes", wide);
      const descriptions = [
        !loc?.active ? "Locație inactivă" : null, whole ? "Gestionează integral" : null,
        membershipCount ? `${membershipCount} ${membershipCount === 1 ? "echipă" : "echipe"}` : null,
        managedCount ? `${managedCount} ${managedCount === 1 ? "divizie gestionată" : "divizii gestionate"}` : null,
      ].filter(Boolean);
      const divisions = catalog.divisions.filter(row =>
        (row.active && pairContextActive({ locationId, divisionId: row.id }, catalog)) ||
        localRows.some(item => item.locationId === locationId && item.divisionId === row.id));
      return <section className="admin-location-row" key={locationId} data-location={locationId}>
        <div className="admin-location-heading">
          <button type="button" className="admin-location-toggle" aria-expanded={open} aria-controls={`admin-area-${locationId}`}
            onClick={() => { setExpanded(open ? null : locationId); setRolesOpen(false); }}>
            <span aria-hidden="true">{open ? "▾" : "▸"}</span><span><strong>{label}</strong>
              {descriptions.length ? <small>{descriptions.join(" · ")}</small> : null}</span>
          </button>
          <label className="admin-check"><input type="checkbox" aria-label={`Acces la ${label}`} checked={accessible}
            disabled={!loc?.active && !accessible && !snapshot?.locationIds.includes(locationId)}
            onChange={event => {
              const enabled = event.target.checked;
              if (enabled && (!expanded || !draft.locationIds.length)) setExpanded(locationId);
              setRolesOpen(false);
              onChange({ ...draft, locationIds: toggle(draft.locationIds, locationId, enabled) });
            }} />Acces</label>
        </div>
        {open ? <div className="admin-location-fields" id={`admin-area-${locationId}`}>
          {whole || draft.roles.includes("LOCATION_MANAGER") ? groupChoice("managementScopes", wide,
            `Gestionează integral locația ${label}`, "Gestionează integral locația") : null}
          {!accessible ? <small>Alege accesul explicit pentru a adăuga relații în această locație.</small> : null}
          {accessible || membershipCount || managedCount ? divisions.length ? <>
            <div className="admin-matrix-row admin-matrix-head"><span>Divizie</span><span>Primește lucrări</span><span>Gestionează</span></div>
            {divisions.map(({ id, name }) => {
              const pair = { locationId, divisionId: id };
              return <div className="admin-matrix-row" key={id}>
                <span>{name}{!pairContextActive(pair, catalog) ? <small>Context inactiv</small> : null}</span>
                {groupChoice("memberships", pair, `Primește lucrări în ${name} la ${label}`)}
                {draft.roles.includes("DIVISION_MANAGER") || selected("managementScopes", pair)
                  ? groupChoice("managementScopes", pair, `Gestionează ${name} la ${label}`) : <span aria-hidden="true">—</span>}
              </div>;
            })}
          </> : <SetupGuidance title="Configurează diviziile și asocierile">
            <p>Alege unde poate primi taskuri după asocierea unei divizii active. Autoritatea managerială este separată de atribuirea taskurilor.</p>
          </SetupGuidance> : null}
        </div> : null}
      </section>;
    })}</div>
    {history.length ? <details className="admin-history">
      <summary><strong>Relații inactive ({history.length})</strong></summary>
      <ul className="admin-compact-list">{history.map(({ collection, row }) => {
        const requested = selected(collection, row);
        return <li key={row.id}><strong>{locationLabel(row.locationId, catalog)} · {divisionLabel(row.divisionId, catalog)}</strong>
          <small>{collection === "memberships" ? "Apartenență" : "Responsabilitate"}
            {" · "}{requested ? "Reactivare la salvare" : `Inactivă din ${new Date(row.updatedAt).toLocaleDateString("ro-RO")}`}</small>
          {requested || !problem(collection, row) ? <button type="button" className="secondary compact"
            onClick={() => changePair(collection, row, !requested)}>{requested ? "Anulează reactivarea" : "Reactivează"}</button> : null}
        </li>;
      })}</ul>
    </details> : null}
  </section>;
}

export function AdminAuthoritySummary({ snapshot, catalog, dirty, stale }: {
  snapshot: AdminUserAccessStateDto | null; catalog: AccessCatalog | null; dirty: boolean; stale: boolean;
}) {
  const [open, setOpen] = useState(() => window.matchMedia?.("(min-width: 720px)").matches ?? false);
  const authority = stale ? undefined : snapshot?.authority;
  const relationLabel = (row: AccessPair) => catalog ? `${locationLabel(row.locationId, catalog)} · ${divisionLabel(row.divisionId, catalog)}` : "Catalog indisponibil";
  const eligible = authority?.relationships.filter(row => row.kind === "membership" && !row.issue) ?? [];
  const ineffective = authority?.relationships.filter(row => row.issue) ?? [];
  const configured = snapshot?.accessConfiguration.managementScopes.filter(row => row.active) ?? [];
  return <aside className="admin-authority">
    <details className="admin-panel admin-authority-box" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary><strong>Rezumatul autorității</strong></summary>
      {dirty ? <small className="admin-authority-note">Ciornă nesalvată. Rezumatul reflectă configurația confirmată.</small> : null}
      {!authority ? <p className="muted">{stale ? "Reîncarcă starea confirmată." : snapshot ? "Această versiune API nu furnizează rezumatul autorității." : "Autoritatea va fi disponibilă după salvare."}</p> : <>
        <section><h3>Are acces</h3><p>{catalog && authority.accessibleLocationIds.map(id => locationLabel(id, catalog)).join(" · ") || "Nicio locație activă."}</p></section>
        <section><h3>Poate primi lucrări</h3>
          {eligible.length ? eligible.map(row => <p key={pairKey(row)}>{relationLabel(row)}</p>) : <p>Nicio apartenență eligibilă.</p>}
        </section>
        <section><h3>Responsabilități configurate</h3>
          {configured.length ? configured.map(row => <p key={row.id}>{relationLabel(row)}</p>) : <p>Nicio responsabilitate de locație sau divizie configurată.</p>}
        </section>
        <section><h3>Autoritate operațională efectivă</h3>
          {authority.operationalScopes.length ? authority.accessibleLocationIds.map(id => {
            const scopes = authority.operationalScopes.filter(row => row.locationId === id);
            if (!scopes.length || !catalog) return null;
            const whole = scopes.find(row => row.divisionId === null);
            const named = (value: "readsManagedTasks" | "seesProblemQueue" | "assignsProblemsDirectly") =>
              scopes.filter(row => row.divisionId !== null && row[value]).map(row => divisionLabel(row.divisionId, catalog)).join(" · ");
            return <div className="admin-authority-location" key={id}><strong>{locationLabel(id, catalog)}</strong>
              {whole?.seesProblemQueue || named("seesProblemQueue") ? <p>Coada de probleme · {whole?.seesProblemQueue ? "Locație" : named("seesProblemQueue")}</p> : null}
              {whole?.readsManagedTasks || named("readsManagedTasks") ? <p>Citire managerială Task · {whole?.readsManagedTasks ? "Locație" : named("readsManagedTasks")}</p> : null}
              {named("assignsProblemsDirectly") ? <p>Atribuire directă · {named("assignsProblemsDirectly")}</p> : null}
            </div>;
          }) : <p>Nicio arie managerială operațională confirmată.</p>}
          <small>Reatribuirea, rezolvarea, aprobarea și verificarea se autorizează separat pentru fiecare înregistrare.</small>
        </section>
        {ineffective.length ? <section><h3>Inefective acum</h3>{ineffective.map(row =>
          <p key={row.kind + pairKey(row)}>{relationLabel(row)}<small>{row.kind === "membership" ? "Apartenență" : "Responsabilitate"}
            {" · "}{relationshipIssueLabels[row.issue!]}</small></p>)}</section> : null}
      </>}
    </details>
  </aside>;
}
