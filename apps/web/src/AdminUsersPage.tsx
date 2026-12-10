import {
  adminCreateUserSchema, adminUpdateUserSchema, type AdminAccessConfigurationInput,
  type AdminUserAccessStateDto, type AdminUserDto, type RoleCode,
} from "@barrels/contracts";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { AdminAuthoritySummary, AdminUserAccessEditor } from "./AdminUserAccessEditor";
import { adminUserPath, useAdminCatalog } from "./AdminWorkspace";
import { ApiError, createAdminUser, getAdminUserAccessState, listAdminUsers, updateAdminUser } from "./api";
import { appNavigationState, BackButton, useAppBack } from "./app-navigation";
import {
  accessDraftFromSnapshot, accessDraftProblem, accessRoleLabels, activeAccess, catalogSearch,
  newAccessDraft, removalConfirmation, sameConfiguration, sameSelection,
} from "./admin-user-access-model";
import { useAuth } from "./auth";
import { confirmDiscardDraft } from "./NavigationLeaveGuard";
import { pwaOperations } from "./pwa-update-safety";
import { SetupGuidance } from "./SetupGuidance";
import { useSessionRequestGuard } from "./useSessionRequestGuard";

interface AccountForm {
  active: boolean;
  displayName: string;
  employeeCode: string;
  email: string;
  secret: string;
}
const emptyForm = (): AccountForm => ({ active: true, displayName: "", employeeCode: "", email: "", secret: "" });
export function formFromUser(user: AdminUserDto): AccountForm {
  return { active: user.active, displayName: user.displayName,
    employeeCode: user.employeeCode ?? "", email: user.email ?? "", secret: "" };
}

function completeState(user: AdminUserDto): AdminUserAccessStateDto {
  if (!user?.accessStateToken?.match(/^v1:[a-f0-9]{64}$/) || !Array.isArray(user.accessConfiguration?.memberships) ||
    !Array.isArray(user.accessConfiguration?.managementScopes))
    throw new Error("Starea completă a accesului nu a fost primită. Reîncarcă datele.");
  return user as AdminUserAccessStateDto;
}

interface SubmittedAccess {
  active: boolean;
  displayName: string;
  employeeCode?: string | null;
  email?: string | null;
  roles: RoleCode[];
  locationIds: string[];
  accessConfiguration?: AdminAccessConfigurationInput;
}
interface UnconfirmedSave {
  receipt: string;
  submitted: SubmittedAccess;
  previousToken?: string;
  pinRequested: boolean;
}
function matchesSubmitted(saved: AdminUserAccessStateDto, input: SubmittedAccess): boolean {
  return saved.active === input.active && saved.displayName === input.displayName &&
    (saved.employeeCode ?? null) === (input.employeeCode ?? null) && (saved.email ?? null) === (input.email ?? null) &&
    sameSelection(saved.roles, input.roles) && sameSelection(saved.locationIds, input.locationIds) &&
    Boolean(input.accessConfiguration && sameConfiguration(activeAccess(saved), input.accessConfiguration));
}

export function AdminUsersPage() {
  const { token } = useAuth();
  const { catalog } = useAdminCatalog();
  const route = useLocation();
  const [params] = useSearchParams();
  const user = params.get("user");
  const { context, begin } = useSessionRequestGuard("administration-users");
  const [list, setList] = useState<{ context: object; users: AdminUserDto[]; error?: string }>();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [change, setChange] = useState<{ user: AdminUserAccessStateDto; context: object; created: boolean }>();
  const load = useCallback(async () => {
    if (!token) return;
    const valid = begin();
    try {
      const users = await listAdminUsers(token);
      if (valid()) setList({ context, users });
    } catch {
      if (valid()) setList({ context, users: [], error: "Lista utilizatorilor nu a putut fi încărcată." });
    }
  }, [begin, context, token]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (change?.created && change.user.id === user) setChange(undefined);
  }, [change, user]);

  function saved(value: AdminUserAccessStateDto, created: boolean) {
    setChange({ context, user: value, created });
    setList(current => {
      if (current?.context !== context) return current;
      const users = current.users.some(row => row.id === value.id)
        ? current.users.map(row => row.id === value.id ? value : row) : [...current.users, value];
      return { context, users: users.sort((a, b) => a.displayName.localeCompare(b.displayName, "ro")) };
    });
  }

  if (user) return <AdminUserEditor key={user} userId={user === "new" ? null : user}
    initial={change?.context === context && change.created && change.user.id === user ? change.user : undefined}
    onSaved={saved} />;
  const users = list?.context === context ? list.users : [];
  const visible = users.filter(row =>
    (status === "all" || row.active === (status === "active")) &&
    catalogSearch(row.displayName + " " + (row.employeeCode ?? "")).includes(catalogSearch(search.trim())));
  return <section className="admin-ux-page" data-navigation-draft="false">
    <div className="admin-page-heading">
      <div><h1>Utilizatori</h1><p className="muted">{users.filter(row => row.active).length} conturi active din {users.length}</p></div>
      <Link to={adminUserPath("new")} state={appNavigationState(route)} className="primary admin-button">+ Adaugă utilizator</Link>
    </div>
    {catalog && !catalog.locations.some(row => row.active) ? <SetupGuidance title="Configurează mai întâi o locație">
      <p>Un cont nou necesită acces explicit la o locație activă. <Link to="/admin/locations" state={appNavigationState(route)}>Deschide Locații</Link></p>
    </SetupGuidance> : null}
    {list?.context !== context ? <p role="status">Se încarcă utilizatorii…</p> : list.error ? <div className="error" role="alert">
      {list.error} <button type="button" className="secondary compact" onClick={() => void load()}>Reîncarcă lista</button>
    </div> : <section className="admin-list-panel" aria-label="Lista utilizatorilor">
      <div className="admin-list-toolbar">
        <input aria-label="Caută utilizatori" type="search" value={search} placeholder="Caută după nume sau utilizator"
          onChange={event => setSearch(event.target.value)} />
        <select aria-label="Starea contului" value={status} onChange={event => setStatus(event.target.value)}>
          <option value="all">Toate conturile</option><option value="active">Activi</option><option value="inactive">Inactivi</option>
        </select>
      </div>
      <div className="admin-list-heading admin-users-row"><span>Utilizator</span><span>Roluri</span><span>Locații</span><span>Stare</span><span /></div>
      {visible.map(row => <Link key={row.id} className="admin-users-row admin-list-row" to={adminUserPath(row.id)}
        state={appNavigationState(route)} data-user-id={row.id}>
        <span className="admin-person"><span className="admin-avatar" aria-hidden="true">{row.displayName.split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase()}</span>
          <span><strong>{row.displayName}</strong>{row.employeeCode ? <small>{row.employeeCode}</small> : null}</span></span>
        <span className="admin-row-description">{row.roles.map(role => accessRoleLabels[role]).join(" · ")}</span>
        <span className="admin-row-count">{row.locationIds.length}</span>
        <span className={`admin-status ${row.active ? "active" : ""}`}>{row.active ? "Activ" : "Inactiv"}</span>
        <span className="admin-row-chevron" aria-hidden="true">›</span>
      </Link>)}
      {!visible.length ? <p className="admin-list-empty muted">Niciun rezultat pentru filtrele alese.</p> : null}
    </section>}
  </section>;
}

function AdminUserEditor({ userId, initial, onSaved }: {
  userId: string | null;
  initial?: AdminUserAccessStateDto;
  onSaved: (saved: AdminUserAccessStateDto, created: boolean) => void;
}) {
  const auth = useAuth();
  const { catalog, loading: catalogLoading, reload: reloadCatalog } = useAdminCatalog();
  const { context, begin } = useSessionRequestGuard("administration-editor");
  const route = useLocation();
  const navigate = useNavigate();
  const back = useAppBack();
  const [form, setForm] = useState(() => initial ? formFromUser(initial) : emptyForm());
  const [access, setAccess] = useState(() => initial ? accessDraftFromSnapshot(initial) : newAccessDraft());
  const [snapshot, setSnapshot] = useState<AdminUserAccessStateDto | null>(initial ?? null);
  const [loaded, setLoaded] = useState<object | null>(initial || !userId ? context : null);
  const [loading, setLoading] = useState(Boolean(userId && !initial));
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);
  const [pinOpen, setPinOpen] = useState(!userId);
  const [pinVisible, setPinVisible] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [uncertain, setUncertain] = useState<UnconfirmedSave>();
  const [verified, setVerified] = useState<AdminUserAccessStateDto>();
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(initial ? "Utilizator creat cu accesul configurat." : "");
  const [ownAccessChanged, setOwnAccessChanged] = useState(false);
  const [reloadingOwn, setReloadingOwn] = useState(false);
  const busy = useRef(false);
  const mounted = useRef(false);
  const editor = useRef({ dirty, snapshot, uncertain, loaded });
  editor.current = { dirty, snapshot, uncertain, loaded };
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const install = useCallback((state: AdminUserAccessStateDto | null) => {
    setSnapshot(state);
    setForm(state ? formFromUser(state) : emptyForm());
    setAccess(state ? accessDraftFromSnapshot(state) : newAccessDraft());
    setLoaded(context);
    setDirty(false);
    setPinVisible(false);
    setPinOpen(!userId);
    setConflict(false);
    setUncertain(undefined);
    setVerified(undefined);
  }, [context, userId]);

  const load = useCallback(async (discard = false) => {
    if (!auth.token || busy.current) return;
    if (!userId) { setLoaded(context); return; }
    const current = begin();
    setLoading(true);
    setError("");
    try {
      const state = completeState(await getAdminUserAccessState(auth.token, userId, true));
      if (!current()) return;
      if (state.id !== userId) throw new Error("Starea primită nu corespunde utilizatorului selectat.");
      const previous = editor.current;
      if (!discard && previous.dirty && previous.snapshot) {
        setLoaded(context);
        if (previous.snapshot.accessStateToken !== state.accessStateToken) {
          setConflict(true);
          setError("Accesul utilizatorului a fost modificat între timp. Ciorna este păstrată.");
        } else setSnapshot(state);
      } else install(state);
    } catch (caught) {
      if (current()) setError(caught instanceof Error ? caught.message : "Datele nu au putut fi încărcate.");
    } finally { if (current()) setLoading(false); }
  }, [auth.token, begin, context, install, userId]);

  useEffect(() => {
    if (editor.current.loaded !== context && !editor.current.uncertain) void load();
  }, [context, load]);

  const validation = catalog && loaded === context && !loading ? accessDraftProblem(access, catalog, form.active, snapshot) : null;
  const ready = Boolean(catalog) && loaded === context && !loading && (!userId || Boolean(snapshot));
  function changeAccount(next: AccountForm) { setForm(next); setDirty(true); setSuccess(""); }
  function applySaved(saved: AdminUserAccessStateDto) {
    if (userId && !sameSelection(snapshot?.locationIds ?? [], saved.locationIds) && saved.id === auth.principal?.userId)
      setOwnAccessChanged(true);
    if (!userId) {
      onSaved(saved, true);
      void navigate(adminUserPath(saved.id), { replace: true });
    } else {
      install(saved);
      onSaved(saved, false);
      setSuccess("Configurația a fost salvată.");
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!auth.token || !ready || validation || conflict || uncertain || busy.current) return;
    const basic = {
      active: form.active, displayName: form.displayName,
      employeeCode: form.employeeCode.trim().toLowerCase() || undefined,
      email: form.email.trim() || undefined,
      roles: access.roles, locationIds: access.locationIds, accessConfiguration: access.configuration,
    };
    const update = userId ? adminUpdateUserSchema.safeParse({
      ...basic, employeeCode: basic.employeeCode ?? null, email: basic.email ?? null,
      secret: form.secret || undefined, expectedAccessStateToken: snapshot!.accessStateToken,
    }) : undefined;
    const create = !userId ? adminCreateUserSchema.safeParse({ ...basic, secret: form.secret }) : undefined;
    const parsed = update ?? create!;
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Verifică datele formularului."); return; }
    const confirmations = [
      removalConfirmation(snapshot, access.configuration),
      snapshot?.active && !form.active ? "Contul va deveni inactiv." : null,
      snapshot && snapshot.roles.includes("EXECUTIVE_MANAGER") !== access.roles.includes("EXECUTIVE_MANAGER")
        ? "Se va schimba accesul la Administrare." : null,
      snapshot && form.secret ? "PIN-ul se va reseta." : null,
    ].filter(Boolean);
    if (confirmations.length && !window.confirm(confirmations.join(" ") + " Confirmi salvarea?")) return;
    const { secret, ...submitted } = parsed.data;
    const attempt: UnconfirmedSave = { receipt: `admin/${crypto.randomUUID()}`, submitted,
      previousToken: snapshot?.accessStateToken, pinRequested: Boolean(secret) };
    const current = begin();
    busy.current = true;
    setPending(true);
    setError("");
    setSuccess("");
    try {
      const saved = completeState(userId && update?.success
        ? await updateAdminUser(auth.token, userId, update.data, true, attempt.receipt)
        : await createAdminUser(auth.token, create!.data!, true, attempt.receipt));
      if (userId && saved.id !== userId) throw new Error("Rezultatul nu corespunde utilizatorului selectat.");
      if (current()) applySaved(saved);
      else if (mounted.current) setUncertain(attempt);
    } catch (caught) {
      if (!mounted.current) return;
      if (caught instanceof ApiError && caught.status === 409 && caught.stableCode === "admin_user_state_stale") {
        pwaOperations.confirm(attempt.receipt);
        setConflict(true);
        setError("Accesul utilizatorului a fost modificat între timp. Modificările tale sunt încă în formular.");
      } else if (!(caught instanceof ApiError) || caught.status >= 500 || caught.status === 408) {
        setUncertain(attempt);
        setError("Salvarea nu a putut fi confirmată. Verifică rezultatul înainte să retrimiți.");
      } else { pwaOperations.confirm(attempt.receipt); setError(caught.message); }
    } finally {
      busy.current = false;
      if (mounted.current) setPending(false);
    }
  }

  async function verifyResult() {
    if (!uncertain || !auth.token || busy.current) return;
    const current = begin();
    busy.current = true;
    setPending(true);
    try {
      const id = userId ?? (await listAdminUsers(auth.token)).find(row => row.employeeCode === uncertain.submitted.employeeCode)?.id;
      if (!current()) return;
      if (!id) {
        pwaOperations.confirm(uncertain.receipt);
        setUncertain(undefined);
        setLoaded(context);
        setError("Utilizatorul nu apare încă în listă. Verifică datele și reîncearcă, dacă este cazul.");
        return;
      }
      const state = completeState(await getAdminUserAccessState(auth.token, id, true));
      if (!current()) return;
      if (state.id !== id) throw new Error("Rezultatul nu corespunde utilizatorului selectat.");
      if (userId && state.accessStateToken === uncertain.previousToken) {
        pwaOperations.confirm(uncertain.receipt);
        setSnapshot(state);
        setLoaded(context);
        setUncertain(undefined);
        setError("Nu s-a identificat o salvare nouă. Ciorna poate fi retrimisă.");
      } else if (!uncertain.pinRequested && matchesSubmitted(state, uncertain.submitted)) {
        pwaOperations.confirm(uncertain.receipt);
        applySaved(state);
        setError("");
        setSuccess("Configurația salvată a fost verificată.");
      } else {
        setVerified(state);
        setError(matchesSubmitted(state, uncertain.submitted)
          ? "Configurația salvată corespunde. Rezultatul operațiunii PIN rămâne neconfirmat."
          : "Starea salvată diferă de ciornă. Verifică datele înainte de a continua.");
      }
    } catch {
      if (current()) setError("Rezultatul nu a putut fi verificat. Ciorna este păstrată.");
    } finally { busy.current = false; if (mounted.current) setPending(false); }
  }

  const authorityStale = conflict || Boolean(uncertain) || loaded !== context;
  return <section className="admin-ux-page">
    <div className="admin-detail-heading">
      <nav className="admin-breadcrumb" aria-label="Context"><BackButton />
        <Link to="/admin/users" state={appNavigationState(route)}>Utilizatori</Link></nav>
      <h1>{snapshot?.displayName ?? (userId ? "Utilizator" : "Adaugă utilizator")}</h1>
    </div>
    {error ? <p className="error" role="alert">{error}</p> : null}
    {success ? <p className="success" role="status">{success}</p> : null}
    {loading || catalogLoading ? <p role="status">Se încarcă datele…</p> : null}
    {!catalog && !catalogLoading ? <p className="error" role="alert">Catalogul nu a putut fi încărcat. Salvarea este blocată. <button className="secondary compact" type="button"
      onClick={() => void reloadCatalog()}>Reîncarcă organizarea</button></p> : null}
    {(conflict || (loaded !== context && !loading)) && !uncertain ? <button className="secondary compact" disabled={pending} type="button"
      onClick={() => { if (!dirty || conflict && confirmDiscardDraft()) void load(conflict); else if (!conflict) void load(); }}>
      {conflict ? "Reîncarcă starea salvată" : "Reverifică datele"}</button> : null}
    {uncertain ? <div className="action-row">
      <button className="secondary compact" type="button" disabled={pending} onClick={() => void verifyResult()}>Verifică rezultatul</button>
      {verified ? <button className="secondary compact" type="button" disabled={pending} onClick={() => {
        if (!dirty || confirmDiscardDraft()) {
          pwaOperations.confirm(uncertain.receipt);
          applySaved(verified); setError(""); setSuccess("Starea salvată a fost reîncărcată.");
        }
      }}>Deschide starea verificată</button> : null}
    </div> : null}
    {ownAccessChanged ? <SetupGuidance title="Accesul a fost salvat">
      <p>Accesul propriu a fost salvat. Reîncarcă sesiunea pentru a folosi locațiile actualizate.</p>
      <button className="secondary compact" type="button" disabled={reloadingOwn || pending} onClick={async () => {
        setReloadingOwn(true);
        try { await auth.reloadAccess(); setOwnAccessChanged(false); }
        catch { setError("Salvarea este confirmată. Sesiunea nu a putut fi reverificată."); }
        finally { setReloadingOwn(false); }
      }}>{reloadingOwn ? "Se verifică accesul…" : "Reîncarcă accesul"}</button>
    </SetupGuidance> : null}
    <form className="admin-edit-grid" onSubmit={event => void save(event)}
      data-navigation-draft={dirty ? "true" : "false"} data-pwa-draft={dirty ? "true" : undefined}
      data-navigation-uncertain={uncertain ? "true" : undefined} data-navigation-pending={pending ? "true" : undefined}>
      <fieldset className="admin-panel admin-account-fields" disabled={!ready || pending || Boolean(uncertain)}>
        <legend className="sr-only">Datele contului</legend>
        <div className="admin-panel-title"><h2>Datele contului</h2>
          <label className="admin-check"><input type="checkbox" checked={form.active}
            onChange={event => changeAccount({ ...form, active: event.target.checked })} />Cont activ</label>
        </div>
        <div className="admin-field-grid">
          <label className="admin-field">Nume complet<input name="admin-user-display-name" required minLength={3}
            value={form.displayName} onChange={event => changeAccount({ ...form, displayName: event.target.value })} /></label>
          <label className="admin-field">Nume utilizator<input name="admin-user-employee-code" required={!userId || form.active} maxLength={50}
            autoComplete="off" value={form.employeeCode} onChange={event => changeAccount({ ...form, employeeCode: event.target.value.toLowerCase() })} /></label>
          <label className="admin-field">Email (opțional)<input name="admin-user-email" type="email" autoComplete="off"
            value={form.email} onChange={event => changeAccount({ ...form, email: event.target.value })} /></label>
          {pinOpen ? <label className="admin-field">{userId ? "PIN nou" : "PIN"}<span className="input-with-action">
            <input name="admin-user-new-secret" type={pinVisible ? "text" : "password"} pattern="[0-9]{4}" maxLength={4}
              autoComplete="new-password" inputMode="numeric" required={!userId} value={form.secret}
              onChange={event => changeAccount({ ...form, secret: event.target.value })} />
            <button type="button" className="secondary compact" onClick={() => setPinVisible(value => !value)}>{pinVisible ? "Ascunde" : "Afișează"}</button>
          </span>{userId ? <small>Lasă gol pentru a păstra PIN-ul actual.</small> : null}</label> :
            <div className="admin-field"><span>PIN</span><button type="button" className="secondary compact" onClick={() => setPinOpen(true)}>Resetează PIN</button></div>}
        </div>
      </fieldset>
      <AdminAuthoritySummary snapshot={snapshot} catalog={catalog} dirty={dirty} stale={authorityStale} />
      {catalog ? <fieldset className="admin-relations-fields" disabled={!ready || pending || Boolean(uncertain)}>
        <legend className="sr-only">Acces și responsabilități</legend>
        <AdminUserAccessEditor catalog={catalog} draft={access} snapshot={snapshot} active={form.active}
          onChange={next => { setAccess(next); setDirty(true); setSuccess(""); }} />
      </fieldset> : null}
      <div className="admin-save-row">
        <span>{validation ? <small role="status">{validation}</small> : <small>{dirty ? "Modificări nesalvate" : "Salvare comună"}</small>}</span>
        <div className="action-row">
          <button type="button" className="secondary compact" onClick={back} disabled={pending || Boolean(uncertain)}>Anulează</button>
          <button type="submit" className="primary compact" disabled={!ready || Boolean(validation) || pending || conflict || Boolean(uncertain)}>
            {pending ? "Se verifică…" : userId ? "Salvează" : "Creează utilizatorul"}
          </button>
        </div>
      </div>
    </form>
  </section>;
}
