import type { AdminDivisionDto, AdminLocationDto, AdminOrganizationPersonDto, LocationDivisionDto } from "@barrels/contracts";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  ApiError, activateAdminDivision, activateAdminLocation, activateAdminLocationDivision,
  createAdminDivision, createAdminLocation, createAdminLocationDivision,
  deactivateAdminDivision, deactivateAdminLocation, deactivateAdminLocationDivision,
  listAdminOrganizationPeople, updateAdminDivision, updateAdminLocation,
} from "./api";
import { appNavigationState, BackButton, useAppBack } from "./app-navigation";
import { adminCatalogPath, adminUserPath, useAdminCatalog } from "./AdminWorkspace";
import { useAuth } from "./auth";
import { confirmDiscardDraft } from "./NavigationLeaveGuard";
import { pwaOperations } from "./pwa-update-safety";
import { SetupGuidance } from "./SetupGuidance";
import { catalogSearch, divisionLabel, locationLabel, pairKey, relationshipIssueLabels, type AccessCatalog } from "./admin-user-access-model";
import { useSessionRequestGuard } from "./useSessionRequestGuard";

type CatalogEntity = AdminDivisionDto | AdminLocationDto;
type OrganizationSection = "divisions" | "locations";
const names = { locations: { page: "Locații", add: "Adaugă locație", save: "Salvează locația" },
  divisions: { page: "Divizii", add: "Adaugă divizie", save: "Salvează divizia" } } as const;

export const normalizeOrganizationCode = (value: string): string => value.trim().toUpperCase();
export function findLocationDivisionMapping(mappings: LocationDivisionDto[], divisionId: string, locationId: string) {
  return mappings.find(mapping => mapping.divisionId === divisionId && mapping.locationId === locationId);
}
const staleCatalogCodes = new Set([
  "catalog_state_conflict", "division_not_found", "location_not_found",
  "mapping_already_active", "mapping_already_inactive", "mapping_inactive_exists", "mapping_parent_inactive",
]);
export function organizationErrorMessage(error: unknown) {
  const hints: Record<string, string> = {
    catalog_state_conflict: "Starea catalogului s-a schimbat între timp.",
    division_code_conflict: "Există deja o divizie cu acest cod.",
    location_code_conflict: "Există deja o locație cu acest cod.",
    mapping_already_active: "Asocierea este deja activă.",
    mapping_already_inactive: "Asocierea este deja inactivă.",
    mapping_inactive_exists: "Asocierea există deja în istoric. Reactiveaz-o din listă.",
    mapping_parent_inactive: "Asocierea necesită o locație și o divizie active.",
  };
  return error instanceof ApiError && error.stableCode && hints[error.stableCode] ||
    (error instanceof Error ? error.message : "Operațiunea nu a putut fi finalizată.");
}
function upsert<T extends { id: string }>(items: T[], next: T): T[] {
  return items.some(item => item.id === next.id) ? items.map(item => item.id === next.id ? next : item) : [...items, next];
}
function effectiveMapping(catalog: AccessCatalog, row: LocationDivisionDto) {
  return row.active && catalog.locations.some(item => item.id === row.locationId && item.active) &&
    catalog.divisions.some(item => item.id === row.divisionId && item.active);
}

export function AdminOrganizationPage({ group }: { group: OrganizationSection }) {
  const route = useLocation();
  const [params] = useSearchParams();
  const id = params.get("item");
  const { catalog, loading, reload } = useAdminCatalog();
  const [filters, setFilters] = useState({ locations: { search: "", state: "all" }, divisions: { search: "", state: "all" } });
  if (id) return <OrganizationDetail key={group + ":" + id} group={group} itemId={id} catalog={catalog} />;
  if (!catalog) return <section className="admin-ux-page">
    <h1>{names[group].page}</h1>
    {loading ? <p role="status">Se încarcă organizarea…</p> : <p className="error" role="alert">Catalogul nu a putut fi încărcat.{" "}
      <button className="secondary compact" type="button" onClick={() => void reload()}>Reîncarcă organizarea</button></p>}
  </section>;
  const entities = catalog[group];
  const filter = filters[group];
  const list = [...entities].filter(row => (filter.state === "all" || row.active === (filter.state === "active")) &&
    catalogSearch(row.name + " " + row.code).includes(catalogSearch(filter.search.trim())))
    .sort((a, b) => a.name.localeCompare(b.name, "ro"));
  const linkCount = new Map<string, number>();
  for (const link of catalog.mappings.filter(row => effectiveMapping(catalog, row))) {
    const item = group === "locations" ? link.locationId : link.divisionId;
    linkCount.set(item, (linkCount.get(item) ?? 0) + 1);
  }
  return <section className="admin-ux-page" data-navigation-draft="false">
    <div className="admin-page-heading"><div><h1>{names[group].page}</h1>
      <p className="muted">{entities.filter(row => row.active).length} {group === "locations" ? "locații active" : "divizii active"} din {entities.length}</p></div>
      <Link to={adminCatalogPath(group, "new")} state={appNavigationState(route)} className="primary admin-button">+ {names[group].add}</Link>
    </div>
    <section className="admin-list-panel" aria-label={names[group].page}>
      <div className="admin-list-toolbar">
        <input aria-label={`Caută ${names[group].page.toLowerCase()}`} type="search" value={filter.search} placeholder="Caută după nume sau cod"
          onChange={event => setFilters({ ...filters, [group]: { ...filter, search: event.target.value } })} />
        <select aria-label="Stare" value={filter.state} onChange={event => setFilters({ ...filters, [group]: { ...filter, state: event.target.value } })}>
          <option value="all">Toate</option><option value="active">Active</option><option value="inactive">Inactive</option>
        </select>
      </div>
      <div className="admin-list-heading admin-catalog-row"><span>{group === "locations" ? "Locație" : "Divizie"}</span><span>Cod</span><span>Asocieri</span><span>Stare</span><span /></div>
      {list.map(row => <Link key={row.id} to={adminCatalogPath(group, row.id)} state={appNavigationState(route)}
        className="admin-list-row admin-catalog-row" data-entity-id={row.id}>
        <strong>{row.name}</strong><span className="admin-row-description">{row.code}</span>
        <span className="admin-row-count">{linkCount.get(row.id) ?? 0}</span>
        <span className={`admin-status ${row.active ? "active" : ""}`}>{row.active ? "Activă" : "Inactivă"}</span>
        <span aria-hidden="true" className="admin-row-chevron">›</span>
      </Link>)}
      {!entities.length ? <SetupGuidance title={group === "locations" ? "Nu există încă locații" : "Nu există încă divizii"}>
        <p>{group === "locations" ? "Creează prima locație pentru a configura accesul utilizatorilor." : "Creează prima divizie pentru a o asocia unei locații."}</p>
      </SetupGuidance> : !list.length ? <p className="admin-list-empty muted">Niciun rezultat pentru filtrele alese.</p> : null}
    </section>
  </section>;
}

function OrganizationDetail({ group, itemId, catalog }: {
  group: OrganizationSection; itemId: string; catalog: AccessCatalog | null;
}) {
  const auth = useAuth();
  const route = useLocation();
  const navigate = useNavigate();
  const back = useAppBack();
  const isLoc = group === "locations";
  const other = isLoc ? "divisions" : "locations";
  const entity = catalog?.[group].find(row => row.id === itemId);
  const isNew = itemId === "new";
  const { reload, update, loading: catalogLoading } = useAdminCatalog();
  const { begin } = useSessionRequestGuard("administration-organization-mutation");
  const [editing, setEditing] = useState(isNew);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [dirty, setDirty] = useState(false);
  const [target, setTarget] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [recover, setRecover] = useState<() => Promise<void>>();
  const busy = useRef(false);
  const mounted = useRef(false);
  const latest = useRef({ begin, reload, update });
  latest.current = { begin, reload, update };
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  if (!catalog) return <section className="admin-ux-page" data-navigation-draft={dirty ? "true" : "false"}
    data-pwa-draft={dirty ? "true" : undefined} data-navigation-pending={pending ? "true" : undefined}
    data-navigation-uncertain={recover ? "true" : undefined}>
    <BackButton />
    {catalogLoading ? <p role="status">Se încarcă organizarea…</p> : <p className="error" role="alert">Catalogul nu a putut fi încărcat.{" "}
      <button className="secondary compact" type="button" onClick={() => void reload()}>Reîncarcă organizarea</button></p>}
  </section>;
  const lines = catalog.mappings.filter(row => (isLoc ? row.locationId : row.divisionId) === itemId);
  const counterpartId = (row: LocationDivisionDto) => isLoc ? row.divisionId : row.locationId;
  const candidates = entity?.active ? catalog[other].filter(row => row.active && !lines.some(link => counterpartId(link) === row.id)) : [];

  function patchEntity(saved: CatalogEntity) {
    latest.current.update(current => isLoc ? { ...current, locations: upsert(current.locations, saved) }
      : { ...current, divisions: upsert(current.divisions, saved) });
  }
  function patchMapping(saved: LocationDivisionDto) {
    latest.current.update(current => ({ ...current, mappings: upsert(current.mappings, saved) }));
    setTarget("");
  }

  async function mutation<T>(
    send: (receipt: string) => Promise<T>, apply: (saved: T) => void, check: (next: AccessCatalog) => T | undefined,
    message: string,
  ) {
    if (busy.current || recover || catalogLoading) return;
    const valid = begin();
    const receipt = `admin/${crypto.randomUUID()}`;
    const verify = async () => {
      if (busy.current) return;
      const current = latest.current.begin();
      busy.current = true;
      setPending(true);
      try {
        const next = await latest.current.reload();
        if (!current()) return;
        if (!next) { setError("Rezultatul nu a putut fi verificat."); return; }
        const found = check(next);
        if (found) {
          apply(found);
          setSuccess("Starea salvată a fost verificată.");
          setError("");
        } else setError("Starea curentă diferă de operațiunea cerută. Verifică datele înainte de a reîncerca.");
        pwaOperations.confirm(receipt);
        setRecover(undefined);
      } finally { busy.current = false; if (mounted.current) setPending(false); }
    };

    busy.current = true;
    setPending(true);
    setError("");
    setSuccess("");
    try {
      const confirmed = await send(receipt);
      if (valid()) { apply(confirmed); setSuccess(message); }
      else if (mounted.current) setRecover(() => verify);
    } catch (caught) {
      if (!mounted.current) return;
      if (!(caught instanceof ApiError) || caught.status >= 500 || caught.status === 408) {
        setRecover(() => verify);
        setError("Rezultatul operațiunii este incert. Verifică înainte să reîncerci.");
      } else {
        pwaOperations.confirm(receipt);
        if (valid()) {
          const conflict = caught.stableCode && staleCatalogCodes.has(caught.stableCode);
          if (conflict) await reload();
          if (valid()) setError(organizationErrorMessage(caught));
        }
      }
    } finally { busy.current = false; if (mounted.current) setPending(false); }
  }

  function saveEntity(event: FormEvent) {
    event.preventDefault();
    const token = auth.token;
    if (!token) return;
    const input = { name: name.trim(), code: normalizeOrganizationCode(code) };
    const updateName = isLoc ? updateAdminLocation : updateAdminDivision;
    const create = isLoc ? createAdminLocation : createAdminDivision;
    void mutation(receipt => entity ? updateName(token, entity.id, { name: input.name }, receipt) : create(token, input, receipt),
      saved => {
        patchEntity(saved);
        setDirty(false);
        setEditing(false);
        if (isNew) void navigate(adminCatalogPath(group, saved.id), { replace: true });
      },
      next => next[group].find(row => (entity ? row.id === entity.id : row.code === input.code) && row.name === input.name),
      "Datele au fost salvate.");
  }
  function changeState() {
    const token = auth.token;
    if (!entity || !token) return;
    const active = !entity.active;
    if (!active && !window.confirm("Dezactivezi această înregistrare? Datele și relațiile existente sunt păstrate.")) return;
    const change = isLoc ? active ? activateAdminLocation : deactivateAdminLocation
      : active ? activateAdminDivision : deactivateAdminDivision;
    void mutation(receipt => change(token, entity.id, receipt), patchEntity,
      next => next[group].find(row => row.id === entity.id && row.active === active),
      active ? "Înregistrarea a fost reactivată." : "Înregistrarea a fost dezactivată.");
  }
  function changeMapping(id: string, existing?: LocationDivisionDto) {
    const token = auth.token;
    if (!entity || !token || !id) return;
    const divisionId = isLoc ? id : entity.id;
    const locationId = isLoc ? entity.id : id;
    const active = !existing?.active;
    if (!active && !window.confirm("Dezactivezi asocierea? Relațiile utilizatorilor rămân în istoric.")) return;
    void mutation(receipt => existing
      ? (active ? activateAdminLocationDivision : deactivateAdminLocationDivision)(token, existing.id, receipt)
      : createAdminLocationDivision(token, { divisionId, locationId }, receipt),
      patchMapping, next => {
        const row = findLocationDivisionMapping(next.mappings, divisionId, locationId);
        return row?.active === active ? row : undefined;
      }, active ? "Asociere activă în ambele perspective." : "Asociere dezactivată și păstrată în istoric.");
  }

  return <section className="admin-ux-page" data-navigation-draft={dirty ? "true" : "false"}
    data-pwa-draft={dirty ? "true" : undefined} data-navigation-pending={pending ? "true" : undefined}
    data-navigation-uncertain={recover ? "true" : undefined}>
    <div className="admin-detail-heading">
      <nav className="admin-breadcrumb" aria-label="Context"><BackButton />
        <Link to={`/admin/${group}`} state={appNavigationState(route)}>{names[group].page}</Link></nav>
      <div className="admin-detail-title"><div><h1>{entity?.name ?? (isNew ? names[group].add : "Înregistrare indisponibilă")}</h1>
        {entity ? <p className="muted">{entity.code} · {entity.active ? "Activă" : "Inactivă"}</p> : null}</div>
        {entity && !editing ? <div className="action-row">
          <button type="button" className="secondary compact" disabled={pending || Boolean(recover)}
            onClick={() => { setEditing(true); setName(entity.name); setCode(entity.code); setError(""); setSuccess(""); }}>Editează</button>
          <button type="button" className="secondary compact" disabled={pending || Boolean(recover)} onClick={changeState}>
            {entity.active ? "Dezactivează" : "Reactivează"}</button>
        </div> : null}
      </div>
    </div>
    {error ? <p className="error" role="alert">{error}</p> : null}
    {success ? <p className="success" role="status">{success}</p> : null}
    {recover ? <button className="secondary compact" type="button" disabled={pending} onClick={() => void recover()}>Verifică rezultatul</button> : null}
    {editing ? <form className="admin-panel admin-catalog-form" onSubmit={saveEntity}>
      <fieldset disabled={pending || Boolean(recover)}>
        <legend className="sr-only">{isNew ? names[group].add : "Editează înregistrarea"}</legend>
        <div className="admin-field-grid">
          <label className="admin-field">Nume<input aria-label={`Nume ${isLoc ? "locație" : "divizie"}`} required value={name}
            onChange={event => { setName(event.target.value); setDirty(true); }} /></label>
          <label className="admin-field">Cod<input aria-label={`Cod ${isLoc ? "locație" : "divizie"}`} required readOnly={!isNew} value={code}
            onChange={event => { setCode(event.target.value); setDirty(true); }} /></label>
        </div>
        <div className="action-row">
          <button type="submit" className="primary compact">{names[group].save}</button>
          <button type="button" className="secondary compact" onClick={() => {
            if (isNew) back();
            else if (!dirty || confirmDiscardDraft()) { setEditing(false); setDirty(false); }
          }}>Anulează</button>
        </div>
      </fieldset>
    </form> : null}
    {entity ? <div className="admin-org-grid">
      <section className="admin-panel">
        <h2>{isLoc ? "Divizii asociate" : "Locații asociate"}</h2>
        <p className="muted">{lines.filter(row => effectiveMapping(catalog, row)).length} asocieri active</p>
        <div className="admin-associations">
          {[...lines].sort((a, b) => Number(effectiveMapping(catalog, b)) - Number(effectiveMapping(catalog, a))).map(link => {
            const row = catalog[other].find(item => item.id === counterpartId(link));
            if (!row) return null;
            const on = effectiveMapping(catalog, link);
            return <div className="admin-association-row" key={link.id} data-association-id={row.id}>
              <span><Link className="admin-text-link" to={adminCatalogPath(other, row.id)} state={appNavigationState(route)}>{row.name}</Link>
                <small>{row.code}{!link.active ? ` · ${new Date(link.updatedAt).toLocaleDateString("ro-RO")}` : ""}</small></span>
              <span className={`admin-status ${on ? "active" : ""}`}>{on ? "Activă" : link.active ? "Context inactiv" : "Asociere inactivă"}</span>
              <button type="button" className="secondary compact" aria-label={`${link.active ? "Dezactivează" : "Reactivează"} asocierea ${row.name}`}
                disabled={pending || Boolean(recover) || editing || !entity.active || !row.active}
                onClick={() => changeMapping(row.id, link)}>{link.active ? "Dezactivează" : "Reactivează"}</button>
            </div>;
          })}
          {!lines.length ? <p className="muted">Nicio asociere înregistrată.</p> : null}
        </div>
        {candidates.length && !editing ? <form className="admin-association-form" onSubmit={event => {
          event.preventDefault(); changeMapping(candidates.length === 1 ? candidates[0]!.id : target);
        }}>
          {candidates.length === 1 ? <span><strong>{candidates[0]!.name}</strong><small>Disponibilă pentru asociere</small></span>
            : <label className="admin-field">{isLoc ? "Divizie de asociat" : "Locație de asociat"}
              <select value={target} onChange={event => setTarget(event.target.value)} required>
                <option value="">Alege {isLoc ? "divizia" : "locația"}</option>
                {candidates.map(row => <option value={row.id} key={row.id}>{row.name}</option>)}
              </select></label>}
          <button className="primary compact" type="submit" disabled={pending || Boolean(recover)}>Asociază</button>
          <small className="muted">Accesul utilizatorilor se configurează separat.</small>
        </form> : null}
      </section>
      <OrganizationPeople group={group} itemId={itemId} catalog={catalog} />
    </div> : null}
  </section>;
}

function OrganizationPeople({ group, itemId, catalog }: {
  group: OrganizationSection; itemId: string; catalog: AccessCatalog;
}) {
  const route = useLocation();
  const { token } = useAuth();
  const { context, begin } = useSessionRequestGuard("administration-organization-people");
  const [view, setView] = useState<{ data: AccessCatalog; context: object; rows?: AdminOrganizationPersonDto[]; error?: string }>();
  const load = useCallback(async () => {
    if (!token) return;
    const current = begin();
    try {
      const rows = await listAdminOrganizationPeople(token, group === "locations" ? "location" : "division", itemId);
      if (current()) setView({ data: catalog, context, rows });
    } catch (caught) {
      if (current()) setView({ data: catalog, context, error: caught instanceof ApiError && caught.status === 404
        ? "Această versiune API nu furnizează managerii și apartenențele."
        : "Managerii și apartenențele nu au putut fi încărcate." });
    }
  }, [begin, catalog, context, group, itemId, token]);
  useEffect(() => { void load(); }, [load]);
  if (view?.context !== context || view.data !== catalog) return <p role="status">Se încarcă managerii și apartenențele…</p>;
  if (!view.rows) return <div className="admin-panel"><p className="muted">{view.error}</p>
    <button className="secondary compact" type="button" onClick={() => void load()}>Reîncearcă</button></div>;

  function describe(row: AdminOrganizationPersonDto) {
    const grant = row.kind === "executive" ? "Executive Manager" : divisionLabel(row.divisionId, catalog);
    return group === "locations" ? grant : locationLabel(row.locationId, catalog) +
      (row.kind === "executive" ? " · Executive Manager" : row.divisionId === null ? " · Manager locație" : "");
  }
  function people(rows: AdminOrganizationPersonDto[]) {
    const byUser = new Map<string, AdminOrganizationPersonDto[]>();
    for (const row of rows) byUser.set(row.userId, [...(byUser.get(row.userId) ?? []), row]);
    return [...byUser.values()].map(own => <div className="admin-org-person" key={own[0]!.userId}>
      <Link className="admin-text-link" to={adminUserPath(own[0]!.userId)} state={appNavigationState(route)}>{own[0]!.displayName}</Link>
      <span>{own.map(row => <small key={row.kind + pairKey(row)}>{describe(row)}
        {row.issue ? ` · ${relationshipIssueLabels[row.issue]}` : ""}</small>)}</span>
    </div>);
  }
  return <div className="admin-org-people">{[
    { title: "Manageri", rows: view.rows.filter(row => row.kind !== "membership") },
    { title: "Membrii echipelor", rows: view.rows.filter(row => row.kind === "membership") },
  ].map(({ title, rows }) => {
    const effective = rows.filter(row => !row.issue);
    const inactive = rows.filter(row => row.issue);
    return <section className="admin-panel" key={title}>
      <div className="admin-panel-title"><h2>{title}</h2><small>{new Set(effective.map(row => row.userId)).size} persoane</small></div>
      {effective.length ? people(effective) : <p className="muted">Nicio relație aplicabilă.</p>}
      {inactive.length ? <details className="admin-history"><summary>Relații inactive sau inefective ({inactive.length})</summary>
        {people(inactive)}</details> : null}
    </section>;
  })}</div>;
}
