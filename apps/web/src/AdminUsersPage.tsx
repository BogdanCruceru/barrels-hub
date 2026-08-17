import {
  usernameSchema,
  type AdminCreateUserInput,
  type AdminUpdateUserInput,
  type AdminUserDto,
  type RoleCode,
} from "@barrels/contracts";
import { type FormEvent, useEffect, useState } from "react";
import {
  createAdminUser,
  type LocationDto,
  listAdminUsers,
  listLocations,
  updateAdminUser,
} from "./api";
import { useAuth } from "./auth";

const roleLabels: Record<RoleCode, string> = {
  ACCOUNTING: "Contabilitate",
  CASHIER: "Casier",
  DEPARTMENT_MANAGER: "Department Manager",
  DIVISION_MANAGER: "Division Manager",
  EXECUTIVE_MANAGER: "Executive Manager",
  EXTERNAL_PARTNER: "Partener extern",
  LOCATION_MANAGER: "Location Manager",
  MARKETING: "Marketing",
  STAFF: "Staff",
  TECHNICAL: "Tehnic",
  WAREHOUSE_STAFF: "Depozit",
};

const roleCodes: readonly RoleCode[] = [
  "EXECUTIVE_MANAGER",
  "DIVISION_MANAGER",
  "LOCATION_MANAGER",
  "DEPARTMENT_MANAGER",
  "STAFF",
  "CASHIER",
  "WAREHOUSE_STAFF",
  "ACCOUNTING",
  "TECHNICAL",
  "MARKETING",
  "EXTERNAL_PARTNER",
];

export interface UserFormState {
  active: boolean;
  displayName: string;
  email: string;
  employeeCode: string;
  locationIds: string[];
  roles: RoleCode[];
  secret: string;
}

const emptyForm: UserFormState = {
  active: true,
  displayName: "",
  email: "",
  employeeCode: "",
  locationIds: [],
  roles: ["STAFF"],
  secret: "",
};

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

function optional(value: string): string | undefined {
  return value.trim() || undefined;
}

export interface AdminUserRow {
  editing: boolean;
  user: AdminUserDto;
}

export interface AdminUserCardPresentation {
  actions: readonly ["EDIT_ACCESS"];
  displayName: string;
  roleText: string;
}

export const adminUserFieldCopy = {
  emailHelp: "Nu este folosită pentru autentificare.",
  pinHelp: "Lasă gol pentru a păstra PIN-ul actual.",
  usernameLabel: "Nume utilizator",
} as const;

export function adminUserPinInputType(visible: boolean): "password" | "text" {
  return visible ? "text" : "password";
}

export function buildAdminUserCardPresentation(
  user: AdminUserDto,
): AdminUserCardPresentation {
  return {
    actions: ["EDIT_ACCESS"],
    displayName: user.displayName,
    roleText: user.roles.map((role) => roleLabels[role]).join(" · "),
  };
}

export function buildAdminUserRows(
  users: AdminUserDto[],
  editingUserId: string | undefined,
): AdminUserRow[] {
  return users.map((user) => ({ editing: user.id === editingUserId, user }));
}

export function replaceAdminUserInPlace(
  users: AdminUserDto[],
  saved: AdminUserDto,
): AdminUserDto[] {
  return users.map((user) => (user.id === saved.id ? saved : user));
}

export function AdminUsersPage(): React.JSX.Element {
  const auth = useAuth();
  const [users, setUsers] = useState<AdminUserDto[]>([]);
  const [locations, setLocations] = useState<LocationDto[]>([]);
  const [editing, setEditing] = useState<AdminUserDto | null>(null);
  const [form, setForm] = useState<UserFormState>(emptyForm);
  const [formOpen, setFormOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    if (!auth.token) return;
    void Promise.all([listAdminUsers(auth.token), listLocations(auth.token)])
      .then(([nextUsers, nextLocations]) => {
        setUsers(nextUsers);
        setLocations(nextLocations);
      })
      .catch((caught: unknown) =>
        setError(caught instanceof Error ? caught.message : "Datele nu au putut fi încărcate."),
      );
  }, [auth.token]);

  function openCreate(): void {
    setEditing(null);
    setForm(emptyForm);
    setError("");
    setSuccess("");
    setShowPin(false);
    setFormOpen(true);
  }

  function openEdit(user: AdminUserDto): void {
    setEditing(user);
    setForm(formFromUser(user));
    setError("");
    setSuccess("");
    setShowPin(false);
    setFormOpen(true);
  }

  function closeForm(): void {
    setEditing(null);
    setForm(emptyForm);
    setShowPin(false);
    setFormOpen(false);
  }

  function toggleRole(role: RoleCode): void {
    setForm((current) => ({
      ...current,
      roles: current.roles.includes(role)
        ? current.roles.filter((candidate) => candidate !== role)
        : [...current.roles, role],
    }));
  }

  function toggleLocation(locationId: string): void {
    setForm((current) => ({
      ...current,
      locationIds: current.locationIds.includes(locationId)
        ? current.locationIds.filter((candidate) => candidate !== locationId)
        : [...current.locationIds, locationId],
    }));
  }

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!auth.token) return;
    setPending(true);
    setError("");
    setSuccess("");
    try {
      let normalizedUsername: string | undefined;
      if (form.employeeCode.trim()) {
        const parsedUsername = usernameSchema.safeParse(form.employeeCode);
        if (!parsedUsername.success) {
          setError(parsedUsername.error.issues[0]?.message ?? "Numele de utilizator este invalid.");
          return;
        }
        normalizedUsername = parsedUsername.data;
      } else if (!editing || form.active) {
        setError("Numele de utilizator este obligatoriu pentru un cont activ.");
        return;
      }

      let saved: AdminUserDto;
      if (editing) {
        const input: AdminUpdateUserInput = {
          active: form.active,
          displayName: form.displayName,
          email: optional(form.email),
          employeeCode: normalizedUsername,
          locationIds: form.locationIds,
          roles: form.roles,
          secret: optional(form.secret),
        };
        saved = await updateAdminUser(auth.token, editing.id, input);
      } else {
        if (!normalizedUsername) {
          setError("Numele de utilizator este obligatoriu pentru un cont activ.");
          return;
        }
        const input: AdminCreateUserInput = {
          active: form.active,
          displayName: form.displayName,
          email: optional(form.email),
          employeeCode: normalizedUsername,
          locationIds: form.locationIds,
          roles: form.roles,
          secret: form.secret,
        };
        saved = await createAdminUser(auth.token, input);
      }
      setUsers((current) =>
        editing
          ? replaceAdminUserInPlace(current, saved)
          : [...current, saved].sort((left, right) =>
              left.displayName.localeCompare(right.displayName, "ro"),
            ),
      );
      closeForm();
      setSuccess(
        editing ? "Accesul utilizatorului a fost actualizat." : "Utilizatorul a fost creat.",
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Salvarea a eșuat.");
    } finally {
      setPending(false);
    }
  }

  const locationNames = new Map(locations.map((location) => [location.id, location.name]));
  const activeCount = users.filter((user) => user.active).length;
  const userRows = buildAdminUserRows(users, editing?.id);
  const editor = (
    <form autoComplete="off" className="admin-user-form" onSubmit={(event) => void save(event)}>
      <div className="section-heading">
        <div>
          <p className="eyebrow">{editing ? "EDITARE ACCES" : "CONT NOU"}</p>
          <h2>{editing ? editing.displayName : "Adaugă un utilizator"}</h2>
        </div>
        <button className="secondary compact" onClick={closeForm} type="button">
          Anulează
        </button>
      </div>

      <div className="admin-fields">
        <label>
          Nume complet
          <input
            autoComplete="off"
            name="admin-user-display-name"
            required
            value={form.displayName}
            onChange={(event) => setForm({ ...form, displayName: event.target.value })}
          />
        </label>
        <label>
          {adminUserFieldCopy.usernameLabel}
          <input
            autoComplete="off"
            maxLength={50}
            name="admin-user-employee-code"
            pattern="[a-z0-9]+(?:[._-][a-z0-9]+)*"
            required={!editing || form.active}
            value={form.employeeCode}
            onBlur={() => setForm((current) => ({
              ...current,
              employeeCode: current.employeeCode.trim(),
            }))}
            onChange={(event) =>
              setForm({ ...form, employeeCode: event.target.value.toLowerCase() })
            }
          />
        </label>
        <label>
          PIN nou
          <span className="input-with-action">
            <input
              autoComplete="new-password"
              inputMode="numeric"
              maxLength={4}
              name="admin-user-new-secret"
              pattern="[0-9]{4}"
              required={!editing}
              type={adminUserPinInputType(showPin)}
              value={form.secret}
              onChange={(event) => setForm({ ...form, secret: event.target.value })}
            />
            <button
              className="secondary compact"
              onClick={() => setShowPin((current) => !current)}
              type="button"
            >
              {showPin ? "Ascunde" : "Afișează"}
            </button>
          </span>
          {editing ? <small>{adminUserFieldCopy.pinHelp}</small> : null}
        </label>
        <label>
          Adresă email
          <input
            autoComplete="off"
            name="admin-user-email"
            type="email"
            value={form.email}
            onChange={(event) => setForm({ ...form, email: event.target.value })}
          />
          <small>{adminUserFieldCopy.emailHelp}</small>
        </label>
      </div>

      <fieldset className="access-fieldset">
        <legend>Roluri</legend>
        <div className="choice-grid roles-grid">
          {roleCodes.map((role) => (
            <label className="choice" key={role}>
              <input
                checked={form.roles.includes(role)}
                onChange={() => toggleRole(role)}
                type="checkbox"
              />
              <span>{roleLabels[role]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="access-fieldset">
        <legend>Locații accesibile</legend>
        <div className="choice-grid">
          {locations.map((location) => (
            <label className="choice" key={location.id}>
              <input
                checked={form.locationIds.includes(location.id)}
                onChange={() => toggleLocation(location.id)}
                type="checkbox"
              />
              <span>{location.name}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <label className="status-choice">
        <input
          checked={form.active}
          onChange={(event) => setForm({ ...form, active: event.target.checked })}
          type="checkbox"
        />
        Cont activ
      </label>

      <button className="primary compact" disabled={pending} type="submit">
        {pending ? "Se salvează…" : editing ? "Salvează modificările" : "Creează utilizatorul"}
      </button>
    </form>
  );

  return (
    <section className="admin-page">
      <div className="admin-heading">
        <div>
          <p className="eyebrow">ADMINISTRARE · CORE</p>
          <h1>Utilizatori și acces</h1>
          <p className="muted">
            {activeCount} conturi active din {users.length}
          </p>
        </div>
        <button className="primary compact" onClick={openCreate} type="button">
          Adaugă utilizator
        </button>
      </div>

      {error ? <p className="error">{error}</p> : null}
      {success ? <p className="success">{success}</p> : null}

      {formOpen && !editing ? editor : null}

      <div className="admin-user-list">
        {userRows.map(({ editing: isEditing, user }) => {
          const card = buildAdminUserCardPresentation(user);
          return (
            <article
              className={`admin-user-card ${user.active ? "" : "inactive"} ${
                isEditing ? "editing" : ""
              }`}
              key={user.id}
            >
              <div className="user-card-heading">
                <div>
                  <span className={`user-status ${user.active ? "active" : ""}`}>
                    {user.active ? "Activ" : "Inactiv"}
                  </span>
                  <h2>{card.displayName}</h2>
                  <p>{card.roleText}</p>
                </div>
                <div className="action-row">
                  <button
                    className="secondary compact"
                    onClick={() => openEdit(user)}
                    type="button"
                  >
                    Editează accesul
                  </button>
                </div>
              </div>
              <div className="access-summary">
                <div>
                  <strong>Roluri</strong>
                  <p>{user.roles.map((role) => roleLabels[role]).join(" · ")}</p>
                </div>
                <div>
                  <strong>Locații</strong>
                  <p>
                    {user.locationIds
                      .map((locationId) => locationNames.get(locationId) ?? locationId)
                      .join(" · ")}
                  </p>
                </div>
              </div>
              {formOpen && isEditing ? editor : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}
