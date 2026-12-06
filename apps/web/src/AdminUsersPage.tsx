import {
  type AdminUserDto,
  type AdminUserAccessStateDto,
  type RoleCode,
  adminCreateUserSchema,
  adminUpdateUserSchema,
} from "@barrels/contracts";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { BackButton } from "./app-navigation";
import { Link } from "react-router-dom";
import {
  ApiError,
  createAdminUser,
  getAdminUserAccessState,
  listAdminDivisions,
  listAdminLocationDivisions,
  listAdminLocations,
  listAdminUsers,
  updateAdminUser,
} from "./api";
import { useAuth } from "./auth";
import { AdminUserAccessEditor } from "./AdminUserAccessEditor";
import { SetupGuidance } from "./SetupGuidance";
import { useSessionRequestGuard } from "./useSessionRequestGuard";
import {
  type AccessCatalog,
  type AccessDraft,
  accessDraftFromSnapshot,
  accessDraftProblem,
  accessRoleLabels,
  desiredAccess,
  newAccessDraft,
  removalConfirmation,
} from "./admin-user-access-model";

export interface UserFormState {
  active: boolean;
  displayName: string;
  email: string;
  employeeCode: string;
  locationIds: string[];
  roles: RoleCode[];
  secret: string;
}
const emptyForm = (): UserFormState => ({
  active: true,
  displayName: "",
  email: "",
  employeeCode: "",
  locationIds: [],
  roles: ["STAFF"],
  secret: "",
});
export function formFromUser(user: AdminUserDto): UserFormState {
  return {
    active: user.active,
    displayName: user.displayName,
    email: user.email ?? "",
    employeeCode: user.employeeCode ?? "",
    locationIds: [...user.locationIds],
    roles: [...user.roles],
    secret: "",
  };
}
export const adminUserFieldCopy = {
  emailHelp: "Nu este folosită pentru autentificare.",
  pinHelp: "Lasă gol pentru a păstra PIN-ul actual.",
  usernameLabel: "Nume utilizator",
} as const;
export function adminUserPinInputType(visible: boolean): "password" | "text" {
  return visible ? "text" : "password";
}
export function buildAdminUserCardPresentation(user: AdminUserDto) {
  return {
    actions: ["EDIT_ACCESS"] as const,
    displayName: user.displayName,
    roleText: user.roles.map((role) => accessRoleLabels[role]).join(" · "),
  };
}
export function buildAdminUserRows(users: AdminUserDto[], editingUserId: string | undefined) {
  return users.map((user) => ({ editing: user.id === editingUserId, user }));
}
export function replaceAdminUserInPlace(
  users: AdminUserDto[],
  saved: AdminUserDto,
): AdminUserDto[] {
  return users.map((user) => (user.id === saved.id ? saved : user));
}
function completeState(user: AdminUserDto): AdminUserAccessStateDto {
  if (
    !user.accessStateToken?.match(/^v1:[a-f0-9]{64}$/) ||
    !Array.isArray(user.accessConfiguration?.memberships) ||
    !Array.isArray(user.accessConfiguration?.managementScopes)
  )
    throw new Error("Starea completă a accesului nu a fost primită. Reîncarcă datele.");
  return user as AdminUserAccessStateDto;
}
async function fetchCatalog(token: string): Promise<AccessCatalog> {
  const [locations, divisions, mappings] = await Promise.all([
    listAdminLocations(token),
    listAdminDivisions(token),
    listAdminLocationDivisions(token),
  ]);
  return { locations, divisions, mappings };
}

export function AdminUsersPage(): React.JSX.Element {
  const auth = useAuth();
  const { context, begin } = useSessionRequestGuard();
  const [users, setUsers] = useState<AdminUserDto[]>([]);
  const [catalog, setCatalog] = useState<AccessCatalog | null>(null);
  const [catalogLoad, setCatalogLoad] = useState<{
    context: object; status: "loading" | "ready" | "error";
  }>();
  const [catalogRetry, setCatalogRetry] = useState(0);
  const [editorContext, setEditorContext] = useState<object>();
  const catalogStatus = catalogLoad?.context === context ? catalogLoad.status : "unknown";
  const catalogReady = catalogStatus === "ready" && catalog !== null;
  const [form, setForm] = useState<UserFormState>(emptyForm);
  const [access, setAccess] = useState<AccessDraft>(newAccessDraft);
  const [snapshot, setSnapshot] = useState<AdminUserAccessStateDto | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [loadState, setLoadState] = useState<"loading" | "error" | "ready">("loading");
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [conflict, setConflict] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [recovered, setRecovered] = useState<AdminUserDto | null>(null);
  const [ownAccessSaved, setOwnAccessSaved] = useState<string | null>(null);
  const [accessReloading, setAccessReloading] = useState(false);
  const [accessReloadError, setAccessReloadError] = useState("");
  const revision = useRef(0);
  const busy = useRef(false);

  useEffect(
    () => () => {
      revision.current += 1;
    },
    [],
  );

  useEffect(() => {
    let current = true;
    const currentRequest = begin();
    setCatalogLoad({ context, status: "loading" });
    if (auth.token) {
      void listAdminUsers(auth.token)
        .then((rows) => {
          if (current) setUsers(rows);
        })
        .catch(() => {
          if (current) setError("Lista utilizatorilor nu a putut fi încărcată.");
        });
      void fetchCatalog(auth.token)
        .then((value) => {
          if (!current || !currentRequest()) return;
          setCatalog(value);
          setCatalogLoad({ context, status: "ready" });
        })
        .catch(() => {
          if (current && currentRequest()) setCatalogLoad({ context, status: "error" });
        });
    }
    return () => {
      current = false;
    };
  }, [auth.token, begin, context, catalogRetry]);

  const canDiscard = () => !dirty || window.confirm("Ai modificări nesalvate. Le abandonezi?");
  async function openEditor(userId: string | null, discardApproved = false): Promise<void> {
    if (!auth.token || busy.current || (!discardApproved && !canDiscard())) return;
    const generation = ++revision.current;
    const currentRequest = begin();
    setCatalogLoad({ context, status: "loading" });
    setEditorContext(context);
    setEditingId(userId);
    setSnapshot(null);
    setForm(emptyForm());
    setAccess(newAccessDraft());
    setDirty(false);
    setFormOpen(true);
    setLoadState("loading");
    setError("");
    setSuccess("");
    setConflict(false);
    setUncertain(false);
    setRecovered(null);
    setShowPin(false);
    try {
      const [nextCatalog, state] = await Promise.all([
        fetchCatalog(auth.token),
        userId
          ? getAdminUserAccessState(auth.token, userId).then(completeState)
          : Promise.resolve(null),
      ]);
      if (!currentRequest()) return;
      if (state && state.id !== userId)
        throw new Error("Starea primită nu corespunde utilizatorului selectat.");
      setCatalog(nextCatalog);
      setCatalogLoad({ context, status: "ready" });
      if (generation !== revision.current) return;
      setSnapshot(state);
      if (state) {
        setForm(formFromUser(state));
        setAccess(accessDraftFromSnapshot(state, nextCatalog));
      }
      setLoadState("ready");
    } catch {
      if (!currentRequest()) return;
      setCatalogLoad({ context, status: "error" });
      if (generation !== revision.current) return;
      setLoadState("error");
      setError(
        "Datele complete ale accesului sau catalogul nu au putut fi încărcate. Salvarea este blocată până la reîncărcare.",
      );
    }
  }
  function closeEditor(): void {
    if (busy.current || !canDiscard()) return;
    revision.current += 1;
    setFormOpen(false);
    setEditingId(null);
    setSnapshot(null);
    setForm(emptyForm());
    setAccess(newAccessDraft());
    setDirty(false);
    setError("");
    setShowPin(false);
  }
  function reloadEditor(): void {
    if (
      dirty &&
      !window.confirm("Reîncărcarea va elimina modificările nesalvate din formular. Continui?")
    )
      return;
    void openEditor(editingId, true);
  }
  const editorCurrent = editorContext === context;
  const ready = editorCurrent && loadState === "ready" && catalogReady && (!editingId || snapshot !== null);
  const validation = ready ? accessDraftProblem(access, catalog!, form.active, snapshot) : null;
  function changeForm(next: UserFormState): void {
    setForm(next);
    setDirty(true);
  }

  async function reconcileCreate(username: string): Promise<void> {
    if (!auth.token) return;
    const generation = revision.current;
    setUncertain(true);
    try {
      const rows = await listAdminUsers(auth.token);
      if (generation !== revision.current) return;
      setUsers(rows);
      const existing = rows.find((row) => row.employeeCode?.trim().toLowerCase() === username);
      setRecovered(existing ?? null);
      if (existing)
        setError(
          "Utilizatorul apare deja în sistem. Verifică configurația înainte de a încerca din nou.",
        );
      else {
        setUncertain(false);
        setError(
          "Salvarea nu a putut fi confirmată. Lista a fost verificată și utilizatorul nu apare încă. Verifică datele înainte de o nouă încercare.",
        );
      }
    } catch {
      if (generation === revision.current)
        setError(
          "Salvarea nu a putut fi confirmată, iar lista nu poate fi verificată. Nu retrimite formularul până la reverificare.",
        );
    }
  }
  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!auth.token || busy.current || !ready || conflict || uncertain) return;
    if (validation) {
      setError(validation);
      return;
    }
    const desired = desiredAccess(access);
    const basic = {
      active: form.active,
      displayName: form.displayName,
      employeeCode: form.employeeCode.trim().toLowerCase() || undefined,
      email: form.email.trim() || (editingId ? null : undefined),
      roles: access.roles,
      locationIds: access.locationIds,
      accessConfiguration: desired,
    };
    const update = editingId
      ? adminUpdateUserSchema.safeParse({
          ...basic,
          expectedAccessStateToken: snapshot!.accessStateToken,
          secret: form.secret || undefined,
        })
      : null;
    const create = !editingId
      ? adminCreateUserSchema.safeParse({ ...basic, secret: form.secret })
      : null;
    const parsed = update ?? create!;
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Verifică datele formularului.");
      return;
    }
    const confirmation = removalConfirmation(snapshot, desired);
    if (confirmation && !window.confirm(confirmation)) return;
    busy.current = true;
    setPending(true);
    setError("");
    setSuccess("");
    try {
      const saved = completeState(
        editingId && update?.success
          ? await updateAdminUser(auth.token, editingId, update.data)
          : await createAdminUser(auth.token, create!.data!),
      );
      if (editingId && saved.id !== editingId)
        throw new Error("Starea primită nu corespunde utilizatorului salvat.");
      if (saved.id === auth.principal?.userId && snapshot &&
          [...new Set(snapshot.locationIds)].sort().join(",") !== [...new Set(saved.locationIds)].sort().join(",")) {
        setOwnAccessSaved(saved.id);
        setAccessReloadError("");
      }
      // Retain authoritative response/token even if list refresh fails.
      setSnapshot(saved);
      setForm(formFromUser(saved));
      setAccess(accessDraftFromSnapshot(saved, catalog!));
      setDirty(false);
      setUsers((rows) =>
        rows.some((row) => row.id === saved.id)
          ? replaceAdminUserInPlace(rows, saved)
          : [...rows, saved],
      );
      let listWarning = "";
      try {
        setUsers(await listAdminUsers(auth.token));
      } catch {
        listWarning = " Lista nu a putut fi reîncărcată; datele salvate sunt păstrate.";
      }
      setFormOpen(false);
      setEditingId(null);
      setShowPin(false);
      setSuccess(
        `${editingId ? "Accesul utilizatorului a fost actualizat." : "Utilizatorul a fost creat cu accesul configurat."}${listWarning}`,
      );
    } catch (caught) {
      if (
        caught instanceof ApiError &&
        caught.status === 409 &&
        caught.stableCode === "admin_user_state_stale"
      ) {
        setConflict(true);
        setError(
          "Accesul acestui utilizator a fost modificat între timp. Reîncarcă datele înainte de a salva.",
        );
      } else if (
        !editingId &&
        (!(caught instanceof ApiError) || caught.status >= 500 || caught.status === 408)
      ) {
        await reconcileCreate(basic.employeeCode!);
      } else
        setError(
          caught instanceof Error
            ? caught.message
            : "Salvarea a eșuat. Modificările sunt păstrate în formular.",
        );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  const editor = (
    <form
      autoComplete="off"
      className="admin-user-form"
      data-navigation-draft={dirty}
      onSubmit={(event) => void save(event)}
      aria-busy={pending || (editorCurrent && loadState === "loading")}
    >
      <div className="section-heading">
        <div>
          <p className="eyebrow">{editingId ? "EDITARE ACCES" : "CONT NOU"}</p>
          <h2>
            {snapshot?.displayName ??
              (editingId ? "Se încarcă utilizatorul" : "Adaugă un utilizator")}
          </h2>
        </div>
        <button
          className="secondary compact"
          disabled={pending}
          onClick={closeEditor}
          type="button"
        >
          Anulează
        </button>
      </div>
      {editorCurrent && loadState === "loading" ? (
        <p role="status">Se încarcă datele complete și catalogul…</p>
      ) : null}
      {!editorCurrent ? <p className="error" role="alert">Sesiunea s-a actualizat. Reîncarcă datele înainte de a continua editarea.</p> : null}
      {!editorCurrent || loadState === "error" || conflict ? (
        <button
          className="secondary compact"
          disabled={pending}
          onClick={reloadEditor}
          type="button"
        >
          Reîncarcă datele
        </button>
      ) : null}
      {uncertain ? (
        <div className="membership-warning">
          {recovered ? (
            <button
              type="button"
              className="secondary compact"
              disabled={pending}
              onClick={() => void openEditor(recovered.id)}
            >
              Verifică utilizatorul existent
            </button>
          ) : (
            <button
              type="button"
              className="secondary compact"
              disabled={pending}
              onClick={() => void reconcileCreate(form.employeeCode.trim().toLowerCase())}
            >
              Reverifică lista utilizatorilor
            </button>
          )}
        </div>
      ) : null}
      <fieldset className="admin-editor-fields" disabled={!ready || pending || uncertain}>
        <legend className="sr-only">Date utilizator și acces</legend>
        <fieldset className="access-fieldset">
          <legend>Identitate</legend>
          <div className="admin-fields">
            <label>
              Nume complet
              <input
                autoComplete="off"
                name="admin-user-display-name"
                required
                minLength={3}
                value={form.displayName}
                onChange={(event) => changeForm({ ...form, displayName: event.target.value })}
              />
            </label>
            <label>
              {adminUserFieldCopy.usernameLabel}
              <input
                autoComplete="off"
                maxLength={50}
                name="admin-user-employee-code"
                pattern="[a-z0-9]+(?:[._-][a-z0-9]+)*"
                required={!editingId || form.active}
                value={form.employeeCode}
                onChange={(event) =>
                  changeForm({ ...form, employeeCode: event.target.value.toLowerCase() })
                }
              />
            </label>
            <label>
              {editingId ? "PIN nou" : "PIN"}
              <span className="input-with-action">
                <input
                  autoComplete="new-password"
                  inputMode="numeric"
                  maxLength={4}
                  name="admin-user-new-secret"
                  pattern="[0-9]{4}"
                  required={!editingId}
                  type={adminUserPinInputType(showPin)}
                  value={form.secret}
                  onChange={(event) => changeForm({ ...form, secret: event.target.value })}
                />
                <button
                  className="secondary compact"
                  onClick={() => setShowPin((value) => !value)}
                  type="button"
                >
                  {showPin ? "Ascunde" : "Afișează"}
                </button>
              </span>
              {editingId ? <small>{adminUserFieldCopy.pinHelp}</small> : null}
            </label>
            <label>
              Adresă email
              <input
                autoComplete="off"
                name="admin-user-email"
                type="email"
                value={form.email}
                onChange={(event) => changeForm({ ...form, email: event.target.value })}
              />
              <small>{adminUserFieldCopy.emailHelp}</small>
            </label>
          </div>
          <label className="choice access-mode-button">
            <input
              type="checkbox"
              checked={form.active}
              onChange={(event) => changeForm({ ...form, active: event.target.checked })}
            />
            Cont activ
          </label>
        </fieldset>
        {ready ? (
          <AdminUserAccessEditor
            draft={access}
            catalog={catalog!}
            snapshot={snapshot}
            active={form.active}
            onChange={(next) => {
              setAccess(next);
              setDirty(true);
            }}
          />
        ) : null}
      </fieldset>
      {validation ? (
        <p className="membership-warning" role="status">
          {validation}
        </p>
      ) : null}
      <div className="admin-save-bar">
        <button
          className="primary compact"
          disabled={!ready || pending || conflict || uncertain || Boolean(validation)}
          type="submit"
        >
          {pending ? "Se salvează…" : editingId ? "Salvează modificările" : "Creează utilizatorul"}
        </button>
        <small>Toate modificările se salvează împreună.</small>
      </div>
    </form>
  );
  const locationNames = new Map(catalogReady ? catalog!.locations.map((row) => [row.id, row.name]) : []);
  async function reloadOwnAccess(): Promise<void> {
    if (busy.current) return;
    busy.current = true;
    setAccessReloading(true);
    setAccessReloadError("");
    try {
      await auth.reloadAccess();
      setOwnAccessSaved(null);
      setSuccess("Accesul a fost salvat și reverificat.");
    } catch {
      setAccessReloadError("Salvarea este confirmată, dar accesul sesiunii nu a putut fi reverificat. Încearcă din nou.");
    } finally {
      busy.current = false;
      setAccessReloading(false);
    }
  }
  return (
    <section className="admin-page">
      <div className="admin-heading">
        <div>
          <p className="eyebrow">ADMINISTRARE · CORE</p>
          <div className="page-title"><BackButton /><h1>Utilizatori și acces</h1></div>
          <p className="muted">
            {users.filter((user) => user.active).length} conturi active din {users.length}
          </p>
        </div>
        <button
          className="primary compact"
          disabled={pending}
          onClick={() => void openEditor(null)}
          type="button"
        >
          Adaugă utilizator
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
      {ownAccessSaved === auth.principal?.userId ? (
        <SetupGuidance title="Accesul a fost salvat">
          <p>Reîncarcă accesul pentru a folosi locațiile actualizate.</p>
          {accessReloadError ? <p className="error" role="alert">{accessReloadError}</p> : null}
          <button className="primary compact" type="button" disabled={pending || accessReloading} onClick={() => void reloadOwnAccess()}>
            {accessReloading ? "Se verifică accesul…" : "Reîncarcă accesul"}
          </button>
        </SetupGuidance>
      ) : null}
      {catalogStatus === "error" ? (
        <div role="alert">
          <p className="error">Catalogul de organizare nu a putut fi verificat.</p>
          {!formOpen ? <button className="secondary compact" type="button" onClick={() => setCatalogRetry((value) => value + 1)}>Reîncarcă organizarea</button> : null}
        </div>
      ) : null}
      {catalogReady && !catalog!.locations.some((location) => location.active) ? (
        <SetupGuidance title="Configurează mai întâi o locație">
          <p>Un utilizator nou are nevoie de acces la cel puțin o locație activă.</p>
          <Link className="secondary compact" to="/admin/organization">Deschide organizarea</Link>
        </SetupGuidance>
      ) : null}
      {formOpen && !editingId ? editor : null}
      <div className="admin-user-list">
        {buildAdminUserRows(users, editingId ?? undefined).map(({ editing, user }) => (
          <article
            className={`admin-user-card ${user.active ? "" : "inactive"} ${editing ? "editing" : ""}`}
            key={user.id}
          >
            <div className="user-card-heading">
              <div>
                <span className={`user-status ${user.active ? "active" : ""}`}>
                  {user.active ? "Activ" : "Inactiv"}
                </span>
                <h2>{user.displayName}</h2>
                <p>{buildAdminUserCardPresentation(user).roleText}</p>
              </div>
              <div className="action-row">
                <button
                  className="secondary compact"
                  disabled={pending}
                  onClick={() => void openEditor(user.id)}
                  type="button"
                >
                  Editează accesul
                </button>
              </div>
            </div>
            <div className="access-summary">
              <div>
                <strong>Roluri</strong>
                <p>{buildAdminUserCardPresentation(user).roleText}</p>
              </div>
              <div>
                <strong>Locații</strong>
                <p>{user.locationIds.map((id) => locationNames.get(id) ?? id).join(" · ")}</p>
              </div>
            </div>
            {formOpen && editing ? editor : null}
          </article>
        ))}
      </div>
    </section>
  );
}
