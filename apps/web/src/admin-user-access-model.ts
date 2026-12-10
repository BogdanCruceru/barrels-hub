import type {
  AdminAccessConfigurationInput, AdminDivisionDto, AdminLocationDto, AdminRelationshipIssue,
  AdminUserAccessStateDto, LocationDivisionDto, RoleCode,
} from "@barrels/contracts";

export interface AccessCatalog {
  locations: AdminLocationDto[];
  divisions: AdminDivisionDto[];
  mappings: LocationDivisionDto[];
}

export const accessRoleLabels: Record<RoleCode, string> = {
  STAFF: "Angajat / Staff",
  LOCATION_MANAGER: "Manager locație",
  DIVISION_MANAGER: "Manager divizie",
  EXECUTIVE_MANAGER: "Executive Manager",
  CASHIER: "Casier",
  WAREHOUSE_STAFF: "Depozit",
  ACCOUNTING: "Contabilitate",
  TECHNICAL: "Tehnic",
  MARKETING: "Marketing",
  DEPARTMENT_MANAGER: "Department Manager",
  EXTERNAL_PARTNER: "Partener extern",
};

export const relationshipIssueLabels: Record<AdminRelationshipIssue, string> = {
  relationship_inactive: "Relație inactivă",
  account_inactive: "Cont inactiv",
  location_inactive: "Locație inactivă",
  location_access_missing: "Acces la locație lipsă",
  division_inactive: "Divizie inactivă",
  association_inactive: "Asociere indisponibilă",
  role_incompatible: "Rol managerial lipsă",
  assignee_ineligible: "Executant neeligibil",
};

export type AccessPair = { locationId: string; divisionId: string | null };
export type AccessCollection = keyof AdminAccessConfigurationInput;
export const pairKey = (pair: AccessPair) => `${pair.locationId}:${pair.divisionId ?? "*"}`;
export const relationCollections = ["memberships", "managementScopes"] as const;
export const managerRoleFor = (pair: AccessPair): RoleCode => pair.divisionId === null ? "LOCATION_MANAGER" : "DIVISION_MANAGER";

export interface AccessDraft {
  roles: RoleCode[];
  locationIds: string[];
  configuration: AdminAccessConfigurationInput;
}

export const newAccessDraft = (): AccessDraft => ({
  roles: ["STAFF"],
  locationIds: [],
  configuration: { memberships: [], managementScopes: [] },
});

export function activeAccess(snapshot: AdminUserAccessStateDto): AdminAccessConfigurationInput {
  return {
    memberships: snapshot.accessConfiguration.memberships.filter(row => row.active)
      .map(({ locationId, divisionId }) => ({ locationId, divisionId })),
    managementScopes: snapshot.accessConfiguration.managementScopes.filter(row => row.active)
      .map(({ locationId, divisionId }) => ({ locationId, divisionId })),
  };
}

export function accessDraftFromSnapshot(snapshot: AdminUserAccessStateDto): AccessDraft {
  return { roles: [...snapshot.roles], locationIds: [...snapshot.locationIds], configuration: activeAccess(snapshot) };
}

export const sameSelection = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.every(value => right.includes(value));

export function sameConfiguration(left: AdminAccessConfigurationInput, right: AdminAccessConfigurationInput): boolean {
  return relationCollections.every(collection => sameSelection(left[collection].map(pairKey), right[collection].map(pairKey)));
}

export function pairContextActive(pair: AccessPair, catalog: AccessCatalog): boolean {
  return catalog.locations.some(row => row.id === pair.locationId && row.active) &&
    (pair.divisionId === null || (catalog.divisions.some(row => row.id === pair.divisionId && row.active) &&
      catalog.mappings.some(row => row.locationId === pair.locationId && row.divisionId === pair.divisionId && row.active)));
}

// Configuration validation only. Effective authority always comes from the API.
export function pairSelectionProblem(
  pair: AccessPair, collection: AccessCollection, draft: AccessDraft, catalog: AccessCatalog,
  active: boolean, snapshot: AdminUserAccessStateDto | null,
): string | null {
  if (!draft.locationIds.includes(pair.locationId)) return "Selectează mai întâi accesul la locație.";
  if (collection === "managementScopes" && !draft.roles.includes(managerRoleFor(pair)))
    return "Alege rolul managerial corespunzător pentru această responsabilitate.";
  const retained = snapshot?.accessConfiguration[collection].some(row => row.active && pairKey(row) === pairKey(pair));
  const exists = catalog.locations.some(row => row.id === pair.locationId) &&
    (pair.divisionId === null || (catalog.divisions.some(row => row.id === pair.divisionId) &&
      catalog.mappings.some(row => row.locationId === pair.locationId && row.divisionId === pair.divisionId)));
  if (!exists) return "Locația, divizia sau asocierea nu mai există. Reîncarcă datele.";
  if (!retained && (!active || !pairContextActive(pair, catalog)))
    return "O relație nouă sau reactivată necesită un cont și un context activ.";
  return null;
}

export function accessDraftProblem(
  draft: AccessDraft, catalog: AccessCatalog, active: boolean, snapshot: AdminUserAccessStateDto | null,
): string | null {
  if (!draft.roles.length) return "Selectează cel puțin un rol.";
  if (!draft.locationIds.length && !(snapshot && !snapshot.locationIds.length && snapshot.active === active &&
      sameSelection(snapshot.roles, draft.roles) && sameConfiguration(activeAccess(snapshot), draft.configuration)))
    return "Selectează cel puțin o locație pentru noua configurație.";
  if (draft.locationIds.some(id => !snapshot?.locationIds.includes(id) && !catalog.locations.some(row => row.id === id && row.active)))
    return "Locațiile noi trebuie să fie active.";
  for (const collection of relationCollections) {
    for (const pair of draft.configuration[collection]) {
      const problem = pairSelectionProblem(pair, collection, draft, catalog, active, snapshot);
      if (problem) return problem;
    }
  }
  return null;
}

export function removalConfirmation(
  snapshot: AdminUserAccessStateDto | null,
  desired: AdminAccessConfigurationInput,
): string | null {
  if (!snapshot) return null;
  const messages = [];
  if (snapshot.accessConfiguration.memberships.some(row => row.active) && !desired.memberships.length)
    messages.push("Vei elimina toate apartenențele active ale utilizatorului.");
  if (snapshot.accessConfiguration.managementScopes.some(row => row.active) && !desired.managementScopes.length)
    messages.push("Vei revoca toate responsabilitățile manageriale configurate.");
  return messages.join(" ") || null;
}

export const catalogSearch = (value: string) => value.toLocaleLowerCase("ro").normalize("NFD").replace(/\p{Diacritic}/gu, "");
export function locationLabel(id: string, catalog: AccessCatalog): string {
  return catalog.locations.find(row => row.id === id)?.name ?? "Locație indisponibilă";
}
export function divisionLabel(id: string | null, catalog: AccessCatalog): string {
  return id === null ? "Întreaga locație" : catalog.divisions.find(row => row.id === id)?.name ?? "Divizie indisponibilă";
}
