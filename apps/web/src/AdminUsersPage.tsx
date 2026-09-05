import {
  type AdminCreateUserInput,
  type AdminDivisionDto,
  type AdminLocationDto,
  type AdminUpdateUserInput,
  type AdminUserDto,
  type AdminUserMembershipDto,
  type LocationDivisionDto,
  type RoleCode,
  usernameSchema,
} from "@barrels/contracts";
import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  ApiError,
  activateAdminUserMembership,
  createAdminUser,
  createAdminUserMembership,
  deactivateAdminUserMembership,
  type LocationDto,
  listAdminDivisions,
  listAdminLocationDivisions,
  listAdminLocations,
  listAdminUserMemberships,
  listAdminUsers,
  listLocations,
  updateAdminUser,
} from "./api";
import { AdminUserManagementScopes } from "./AdminUserManagementScopes";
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

export const membershipSectionCopy = {
  currentLocationsHelp: "Aceste locații sunt folosite în prezent de permisiunile aplicației.",
  helper:
    "Locația și divizia descriu unde lucrează utilizatorul. Aceste apartenențe nu modifică încă permisiunile sale în aplicație.",
  rolesHelp: "Rolurile stabilesc ce tipuri de acțiuni poate efectua utilizatorul.",
} as const;

const staleMembershipCodes = new Set([
  "division_not_found",
  "location_not_found",
  "membership_already_active",
  "membership_already_inactive",
  "membership_inactive_exists",
  "membership_mapping_unavailable",
  "membership_parent_inactive",
  "membership_user_inactive",
  "user_membership_not_found",
  "user_not_found",
]);

export interface MembershipDivisionOption {
  available: boolean;
  division: AdminDivisionDto;
  mapping?: LocationDivisionDto;
  membership?: AdminUserMembershipDto;
  unavailableReasons: string[];
}

export interface MembershipLocationGroup {
  divisions: MembershipDivisionOption[];
  location: AdminLocationDto;
}

export interface MembershipReconciliation {
  accessLocationCount: number;
  configuredLocationCount: number;
  matches: boolean;
}

function membershipPairKey(locationId: string, divisionId: string): string {
  return `${locationId}:${divisionId}`;
}

function locationCountLabel(count: number): string {
  return count === 1 ? "locație" : "locații";
}

export function buildMembershipLocationGroups(
  user: AdminUserDto,
  memberships: AdminUserMembershipDto[],
  locations: AdminLocationDto[],
  divisions: AdminDivisionDto[],
  mappings: LocationDivisionDto[],
): MembershipLocationGroup[] {
  const locationById = new Map(locations.map((location) => [location.id, location]));
  const divisionById = new Map(divisions.map((division) => [division.id, division]));
  const mappingByPair = new Map(
    mappings.map((mapping) => [membershipPairKey(mapping.locationId, mapping.divisionId), mapping]),
  );
  const membershipByPair = new Map(
    memberships.map((membership) => [
      membershipPairKey(membership.locationId, membership.divisionId),
      membership,
    ]),
  );
  const visiblePairs = new Map<string, { divisionId: string; locationId: string }>();

  for (const mapping of mappings) {
    if (!mapping.active) continue;
    visiblePairs.set(membershipPairKey(mapping.locationId, mapping.divisionId), mapping);
  }
  for (const membership of memberships) {
    visiblePairs.set(membershipPairKey(membership.locationId, membership.divisionId), membership);
  }

  const groups = new Map<string, MembershipLocationGroup>();
  for (const [key, pair] of visiblePairs) {
    const location = locationById.get(pair.locationId);
    const division = divisionById.get(pair.divisionId);
    if (!location || !division) continue;
    const mapping = mappingByPair.get(key);
    const membership = membershipByPair.get(key);
    const unavailableReasons = [
      ...(!user.active ? ["Utilizator inactiv"] : []),
      ...(!location.active ? ["Locație inactivă"] : []),
      ...(!division.active ? ["Divizie inactivă"] : []),
      ...(!mapping?.active ? ["Relație locație–divizie inactivă"] : []),
    ];
    const group = groups.get(location.id) ?? { divisions: [], location };
    group.divisions.push({
      available: unavailableReasons.length === 0,
      division,
      mapping,
      membership,
      unavailableReasons,
    });
    groups.set(location.id, group);
  }

  return [...groups.values()]
    .map((group) => ({
      ...group,
      divisions: [...group.divisions].sort(
        (left, right) =>
          left.division.code.localeCompare(right.division.code, "ro") ||
          left.division.name.localeCompare(right.division.name, "ro") ||
          left.division.id.localeCompare(right.division.id),
      ),
    }))
    .sort(
      (left, right) =>
        left.location.code.localeCompare(right.location.code, "ro") ||
        left.location.name.localeCompare(right.location.name, "ro") ||
        left.location.id.localeCompare(right.location.id),
    );
}

export function buildMembershipReconciliation(
  user: AdminUserDto,
  memberships: AdminUserMembershipDto[],
): MembershipReconciliation {
  const accessLocations = [...new Set(user.locationIds)].sort();
  const configuredLocations = [
    ...new Set(
      memberships
        .filter((membership) => membership.active)
        .map((membership) => membership.locationId),
    ),
  ].sort();
  return {
    accessLocationCount: accessLocations.length,
    configuredLocationCount: configuredLocations.length,
    matches:
      accessLocations.length === configuredLocations.length &&
      accessLocations.every((locationId, index) => locationId === configuredLocations[index]),
  };
}

export function membershipErrorMessage(error: unknown, refreshed = false): string {
  const stableCode = error instanceof ApiError ? error.stableCode : undefined;
  const mapped: Record<string, string> = {
    division_not_found: "Divizia nu mai este disponibilă.",
    location_not_found: "Locația nu mai este disponibilă.",
    membership_already_active: "Apartenența era deja activă.",
    membership_already_inactive: "Apartenența era deja inactivă.",
    membership_inactive_exists: "Apartenența există deja, dar este inactivă.",
    membership_mapping_unavailable:
      "Relația dintre locație și divizie nu mai este disponibilă.",
    membership_parent_inactive: "Locația sau divizia este inactivă.",
    membership_user_inactive:
      "Utilizatorul este inactiv. Apartenențele nu pot fi create sau reactivate.",
    user_membership_not_found: "Apartenența nu mai există.",
    user_not_found: "Utilizatorul nu mai există.",
  };
  if (stableCode && mapped[stableCode]) {
    return `${mapped[stableCode]}${refreshed ? " Datele au fost reîncărcate." : ""}`;
  }
  return "Apartenența nu a putut fi actualizată.";
}

function membershipErrorNeedsRefresh(error: unknown): boolean {
  return Boolean(
    error instanceof ApiError && error.stableCode && staleMembershipCodes.has(error.stableCode),
  );
}

function upsertMembership(
  memberships: AdminUserMembershipDto[],
  saved: AdminUserMembershipDto,
): AdminUserMembershipDto[] {
  return memberships.some((membership) => membership.id === saved.id)
    ? memberships.map((membership) => (membership.id === saved.id ? saved : membership))
    : [...memberships, saved];
}

export function adminUserPinInputType(visible: boolean): "password" | "text" {
  return visible ? "text" : "password";
}

export function buildAdminUserCardPresentation(user: AdminUserDto): AdminUserCardPresentation {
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
  const [adminLocations, setAdminLocations] = useState<AdminLocationDto[]>([]);
  const [adminDivisions, setAdminDivisions] = useState<AdminDivisionDto[]>([]);
  const [adminMappings, setAdminMappings] = useState<LocationDivisionDto[]>([]);
  const [memberships, setMemberships] = useState<AdminUserMembershipDto[]>([]);
  const [organizationCatalogLoaded, setOrganizationCatalogLoaded] = useState(false);
  const [membershipLoading, setMembershipLoading] = useState(false);
  const [membershipLoadError, setMembershipLoadError] = useState("");
  const [membershipActionError, setMembershipActionError] = useState("");
  const [membershipActionSuccess, setMembershipActionSuccess] = useState("");
  const [membershipPendingKey, setMembershipPendingKey] = useState<string | null>(null);
  const membershipPendingKeyRef = useRef<string | null>(null);
  const editorRevision = useRef(0);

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

  async function loadMembershipEditor(
    userId: string,
    revision: number,
    refreshCatalog = false,
    reportFailure = true,
  ): Promise<boolean> {
    if (!auth.token) return false;
    setMembershipLoading(true);
    setMembershipLoadError("");
    try {
      const catalogRequest =
        refreshCatalog || !organizationCatalogLoaded
          ? Promise.all([
              listAdminLocations(auth.token),
              listAdminDivisions(auth.token),
              listAdminLocationDivisions(auth.token),
            ])
          : Promise.resolve(undefined);
      const [nextMemberships, catalog] = await Promise.all([
        listAdminUserMemberships(auth.token, userId),
        catalogRequest,
      ]);
      if (editorRevision.current !== revision) return false;
      setMemberships(nextMemberships);
      if (catalog) {
        const [nextLocations, nextDivisions, nextMappings] = catalog;
        setAdminLocations(nextLocations);
        setAdminDivisions(nextDivisions);
        setAdminMappings(nextMappings);
        setOrganizationCatalogLoaded(true);
      }
      return true;
    } catch {
      if (editorRevision.current !== revision) return false;
      if (reportFailure) {
        setMembershipLoadError("Apartenențele organizaționale nu au putut fi încărcate.");
      }
      return false;
    } finally {
      if (editorRevision.current === revision) setMembershipLoading(false);
    }
  }

  async function refreshEditingUser(
    userId: string,
    revision: number,
  ): Promise<"failed" | "missing" | "updated"> {
    if (!auth.token) return "failed";
    try {
      const nextUsers = await listAdminUsers(auth.token);
      if (editorRevision.current !== revision) return "failed";
      const refreshedUser = nextUsers.find((user) => user.id === userId);
      setUsers(nextUsers);
      if (!refreshedUser) {
        closeForm();
        setError("Utilizatorul nu mai există. Editorul a fost închis.");
        return "missing";
      }
      setEditing(refreshedUser);
      setForm(formFromUser(refreshedUser));
      return "updated";
    } catch {
      return "failed";
    }
  }

  function openCreate(): void {
    editorRevision.current += 1;
    membershipPendingKeyRef.current = null;
    setEditing(null);
    setForm(emptyForm);
    setError("");
    setSuccess("");
    setMemberships([]);
    setMembershipLoadError("");
    setMembershipActionError("");
    setMembershipActionSuccess("");
    setMembershipPendingKey(null);
    setShowPin(false);
    setFormOpen(true);
  }

  function openEdit(user: AdminUserDto): void {
    const revision = editorRevision.current + 1;
    editorRevision.current = revision;
    membershipPendingKeyRef.current = null;
    setEditing(user);
    setForm(formFromUser(user));
    setError("");
    setSuccess("");
    setMemberships([]);
    setMembershipLoadError("");
    setMembershipActionError("");
    setMembershipActionSuccess("");
    setMembershipPendingKey(null);
    setShowPin(false);
    setFormOpen(true);
    void loadMembershipEditor(user.id, revision);
  }

  function closeForm(): void {
    editorRevision.current += 1;
    membershipPendingKeyRef.current = null;
    setEditing(null);
    setForm(emptyForm);
    setMemberships([]);
    setMembershipLoadError("");
    setMembershipActionError("");
    setMembershipActionSuccess("");
    setMembershipPendingKey(null);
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

  async function runMembershipMutation(
    key: string,
    action: (token: string, userId: string) => Promise<AdminUserMembershipDto>,
  ): Promise<void> {
    if (!auth.token || !editing || membershipPendingKeyRef.current) return;
    const revision = editorRevision.current;
    const userId = editing.id;
    const operationKey = `${revision}:${key}`;
    membershipPendingKeyRef.current = operationKey;
    setMembershipPendingKey(key);
    setMembershipActionError("");
    setMembershipActionSuccess("");
    try {
      let saved: AdminUserMembershipDto;
      try {
        saved = await action(auth.token, userId);
      } catch (caught) {
        if (editorRevision.current !== revision) return;
        if (!membershipErrorNeedsRefresh(caught)) {
          setMembershipActionError(membershipErrorMessage(caught));
          return;
        }

        const stableCode = caught instanceof ApiError ? caught.stableCode : undefined;
        const userRefresh =
          stableCode === "membership_user_inactive" || stableCode === "user_not_found"
            ? await refreshEditingUser(userId, revision)
            : "updated";
        if (userRefresh === "missing" || editorRevision.current !== revision) return;

        const membershipRefresh = await loadMembershipEditor(userId, revision, true, false);
        if (editorRevision.current !== revision) return;
        const refreshSucceeded = userRefresh === "updated" && membershipRefresh;
        setMembershipActionError(
          refreshSucceeded
            ? membershipErrorMessage(caught, true)
            : `${membershipErrorMessage(caught)} Datele actuale nu au putut fi reîncărcate. Reîncearcă actualizarea.`,
        );
        return;
      }

      if (editorRevision.current !== revision) return;
      setMemberships((current) => upsertMembership(current, saved));
      setMembershipActionSuccess("Modificarea apartenenței a fost salvată.");
      const refreshSucceeded = await loadMembershipEditor(userId, revision, false, false);
      if (editorRevision.current === revision && !refreshSucceeded) {
        setMembershipActionError("Datele nu au putut fi reîncărcate. Reîncearcă actualizarea.");
      }
    } finally {
      if (membershipPendingKeyRef.current === operationKey) {
        membershipPendingKeyRef.current = null;
      }
      if (editorRevision.current === revision) {
        setMembershipPendingKey(null);
      }
    }
  }

  async function toggleMembership(
    option: MembershipDivisionOption,
    checked: boolean,
  ): Promise<void> {
    const { membership } = option;
    const locationId = option.mapping?.locationId ?? membership?.locationId;
    if (!locationId) return;
    const key = membershipPairKey(locationId, option.division.id);
    if (membership?.active && !checked) {
      await runMembershipMutation(key, (token, userId) =>
        deactivateAdminUserMembership(token, userId, membership.id),
      );
      return;
    }
    if (membership && !membership.active && checked) {
      await runMembershipMutation(key, (token, userId) =>
        activateAdminUserMembership(token, userId, membership.id),
      );
      return;
    }
    if (!membership && checked && option.mapping) {
      await runMembershipMutation(key, (token, userId) =>
        createAdminUserMembership(token, userId, {
          divisionId: option.division.id,
          locationId,
        }),
      );
    }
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
        editing
          ? "Accesul utilizatorului a fost actualizat."
          : "Utilizatorul a fost creat. După crearea utilizatorului, îi poți configura apartenențele organizaționale din editare.",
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
  const membershipGroups = editing
    ? buildMembershipLocationGroups(
        editing,
        memberships,
        adminLocations,
        adminDivisions,
        adminMappings,
      )
    : [];
  const membershipReconciliation = editing
    ? buildMembershipReconciliation(editing, memberships)
    : undefined;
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
            onBlur={() =>
              setForm((current) => ({
                ...current,
                employeeCode: current.employeeCode.trim(),
              }))
            }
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
        <p className="fieldset-help">{membershipSectionCopy.rolesHelp}</p>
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
        <legend>Locații — acces actual</legend>
        <p className="fieldset-help">{membershipSectionCopy.currentLocationsHelp}</p>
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

      {editing ? (
        <section aria-labelledby="membership-section-title" className="membership-section">
          <div>
            <h3 id="membership-section-title">Apartenențe organizaționale</h3>
            <p className="fieldset-help">{membershipSectionCopy.helper}</p>
          </div>

          {!editing.active ? (
            <p className="membership-notice">
              Utilizatorul este inactiv. Apartenențele existente pot fi dezactivate, dar nu pot fi
              create sau reactivate.
            </p>
          ) : null}

          {membershipLoading ? <p className="muted">Se încarcă apartenențele…</p> : null}
          {membershipLoadError ? (
            <div className="membership-load-error">
              <p className="error">{membershipLoadError}</p>
              <button
                className="secondary compact"
                onClick={() => {
                  setMembershipActionError("");
                  void loadMembershipEditor(editing.id, editorRevision.current, true);
                }}
                type="button"
              >
                Reîncearcă
              </button>
            </div>
          ) : null}

          {!membershipLoading && !membershipLoadError && membershipReconciliation ? (
            <>
              <div className="membership-summary">
                <span>
                  Acces actual: <strong>{membershipReconciliation.accessLocationCount}</strong>{" "}
                  {locationCountLabel(membershipReconciliation.accessLocationCount)}
                </span>
                <span>
                  Apartenențe configurate:{" "}
                  <strong>{membershipReconciliation.configuredLocationCount}</strong>{" "}
                  {locationCountLabel(membershipReconciliation.configuredLocationCount)}
                </span>
              </div>
              {!membershipReconciliation.matches ? (
                <p className="membership-warning">
                  Configurarea organizațională nu corespunde încă locațiilor folosite pentru acces.
                </p>
              ) : null}

              {membershipGroups.length > 0 ? (
                <div className="membership-location-grid">
                  {membershipGroups.map((group) => (
                    <article className="membership-location-card" key={group.location.id}>
                      <div className="membership-location-heading">
                        <h4>{group.location.name}</h4>
                        <span>{group.location.code}</span>
                      </div>
                      <div className="membership-choice-list">
                        {group.divisions.map((option) => {
                          const key = membershipPairKey(group.location.id, option.division.id);
                          const isActive = Boolean(option.membership?.active);
                          const isPending = membershipPendingKey === key;
                          const disabled =
                            membershipPendingKey !== null || (!isActive && !option.available);
                          return (
                            <label
                              className={`membership-choice ${disabled ? "disabled" : ""}`}
                              key={option.division.id}
                            >
                              <input
                                aria-label={`${option.division.name} la ${group.location.name}`}
                                checked={isActive}
                                disabled={disabled}
                                onChange={(event) =>
                                  void toggleMembership(option, event.target.checked)
                                }
                                type="checkbox"
                              />
                              <span>
                                <strong>{option.division.name}</strong>
                                <small>
                                  {isPending
                                    ? "Se actualizează…"
                                    : isActive
                                      ? "Apartenență activă"
                                      : option.membership
                                        ? "Apartenență inactivă"
                                        : "Neconfigurată"}
                                </small>
                                {option.unavailableReasons.length > 0 ? (
                                  <small className="membership-unavailable">
                                    Indisponibil momentan — {option.unavailableReasons.join(" · ")}
                                  </small>
                                ) : null}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="muted">Nu există relații locație–divizie disponibile.</p>
              )}
            </>
          ) : null}

          {membershipActionError ? <p className="error">{membershipActionError}</p> : null}
          {membershipActionSuccess ? <p className="success">{membershipActionSuccess}</p> : null}
        </section>
      ) : null}

      {editing && auth.token ? (
        <AdminUserManagementScopes
          key={`${editing.id}:${editorRevision.current}:${auth.token}`}
          token={auth.token}
          user={editing}
          contextDirty={
            form.active !== editing.active ||
            [...form.roles].sort().join() !== [...editing.roles].sort().join() ||
            [...form.locationIds].sort().join() !== [...editing.locationIds].sort().join()
          }
          userPending={pending}
          refreshUser={() => refreshEditingUser(editing.id, editorRevision.current)}
        />
      ) : null}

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
