import type {
  AdminAccessConfigurationInput,
  AdminDivisionDto,
  AdminLocationDto,
  AdminUserAccessStateDto,
  LocationDivisionDto,
  RoleCode,
} from "@barrels/contracts";

export interface AccessCatalog {
  locations: AdminLocationDto[];
  divisions: AdminDivisionDto[];
  mappings: LocationDivisionDto[];
}
export const accessTypes = {
  STAFF: "Angajat / Staff",
  LOCATION_MANAGER: "Manager locație",
  DIVISION_MANAGER: "Manager divizie",
  EXECUTIVE_MANAGER: "Executive Manager",
} as const;
export type AccessType = keyof typeof accessTypes;
export const functionalRoles: Partial<Record<RoleCode, string>> = {
  CASHIER: "Casier",
  WAREHOUSE_STAFF: "Depozit",
  ACCOUNTING: "Contabilitate",
  TECHNICAL: "Tehnic",
  MARKETING: "Marketing",
};
export const accessRoleLabels: Record<RoleCode, string> = {
  ...accessTypes,
  ...functionalRoles,
  CASHIER: "Casier",
  WAREHOUSE_STAFF: "Depozit",
  ACCOUNTING: "Contabilitate",
  TECHNICAL: "Tehnic",
  MARKETING: "Marketing",
  DEPARTMENT_MANAGER: "Department Manager",
  EXTERNAL_PARTNER: "Partener extern",
};
export type AccessPair = { locationId: string; divisionId: string | null };
export type AccessCollection = "memberships" | "managementScopes";
export const pairKey = (pair: AccessPair) => `${pair.locationId}:${pair.divisionId ?? "*"}`;
export const emptyAccess = (): AdminAccessConfigurationInput => ({
  memberships: [],
  managementScopes: [],
});
export interface AccessDraft {
  mode: "simple" | "advanced";
  type: AccessType;
  roles: RoleCode[];
  locationIds: string[];
  divisionIds: string[];
  assign: boolean;
  advanced: AdminAccessConfigurationInput;
}
export const newAccessDraft = (): AccessDraft => ({
  mode: "simple",
  type: "STAFF",
  roles: ["STAFF"],
  locationIds: [],
  divisionIds: [],
  assign: false,
  advanced: emptyAccess(),
});
export function activeAccess(snapshot: AdminUserAccessStateDto): AdminAccessConfigurationInput {
  return {
    memberships: snapshot.accessConfiguration.memberships
      .filter((row) => row.active)
      .map(({ locationId, divisionId }) => ({ locationId, divisionId })),
    managementScopes: snapshot.accessConfiguration.managementScopes
      .filter((row) => row.active)
      .map(({ locationId, divisionId }) => ({ locationId, divisionId })),
  };
}
export function desiredAccess(draft: AccessDraft): AdminAccessConfigurationInput {
  if (draft.mode === "advanced") return draft.advanced;
  const pairs = draft.locationIds.flatMap((locationId) =>
    draft.divisionIds.map((divisionId) => ({ locationId, divisionId })),
  );
  if (draft.type === "STAFF") return { memberships: pairs, managementScopes: [] };
  if (draft.type === "DIVISION_MANAGER")
    return { memberships: draft.assign ? pairs : [], managementScopes: pairs };
  if (draft.type === "LOCATION_MANAGER")
    return {
      memberships: [],
      managementScopes: draft.locationIds.map((locationId) => ({ locationId, divisionId: null })),
    };
  return emptyAccess();
}
export function pairContextActive(pair: AccessPair, catalog: AccessCatalog): boolean {
  return (
    catalog.locations.some((row) => row.id === pair.locationId && row.active) &&
    (pair.divisionId === null ||
      (catalog.divisions.some((row) => row.id === pair.divisionId && row.active) &&
        catalog.mappings.some(
          (row) =>
            row.locationId === pair.locationId && row.divisionId === pair.divisionId && row.active,
        )))
  );
}
function samePairs(a: AccessPair[], b: AccessPair[]): boolean {
  return (
    a.length === b.length && a.map(pairKey).sort().join("|") === b.map(pairKey).sort().join("|")
  );
}
// A preset is offered only when expanding it produces exactly the active stored pairs.
// No guessing from labels, functional roles, or partial location/division cross-products.
export function losslessSimple(
  draft: AccessDraft,
  catalog: AccessCatalog,
  userActive: boolean,
): AccessDraft | null {
  const roles = draft.roles.filter((role) => !functionalRoles[role]);
  if (roles.length !== 1 || !(roles[0]! in accessTypes) || !userActive) return null;
  if (draft.locationIds.some((id) => !catalog.locations.some((row) => row.id === id && row.active)))
    return null;
  const access = desiredAccess(draft);
  if (
    [...access.memberships, ...access.managementScopes].some(
      (pair) => !pairContextActive(pair, catalog),
    )
  )
    return null;
  const type = roles[0] as AccessType;
  const relevant = type === "STAFF" ? access.memberships : access.managementScopes;
  const divisions = [
    ...new Set(relevant.flatMap((row) => (row.divisionId ? [row.divisionId] : []))),
  ];
  if (type === "DIVISION_MANAGER" && divisions.length !== 1) return null;
  const candidate: AccessDraft = {
    ...draft,
    mode: "simple",
    type,
    divisionIds: divisions,
    assign: access.memberships.length > 0,
  };
  const expanded = desiredAccess(candidate);
  return samePairs(expanded.memberships, access.memberships) &&
    samePairs(expanded.managementScopes, access.managementScopes)
    ? candidate
    : null;
}
export function accessDraftFromSnapshot(
  snapshot: AdminUserAccessStateDto,
  catalog: AccessCatalog,
): AccessDraft {
  const draft: AccessDraft = {
    ...newAccessDraft(),
    mode: "advanced",
    roles: [...snapshot.roles],
    locationIds: [...snapshot.locationIds],
    advanced: activeAccess(snapshot),
  };
  return losslessSimple(draft, catalog, snapshot.active) ?? draft;
}
export function changeAccessType(draft: AccessDraft, type: AccessType): AccessDraft {
  return {
    ...draft,
    type,
    roles: [type, ...draft.roles.filter((role) => functionalRoles[role])],
    divisionIds: [],
    assign: false,
  };
}
// Form/configuration constraints only; the server remains authoritative for authorization.
export function pairSelectionProblem(
  pair: AccessPair,
  collection: AccessCollection,
  draft: AccessDraft,
  catalog: AccessCatalog,
  active: boolean,
  snapshot: AdminUserAccessStateDto | null,
): string | null {
  if (!draft.locationIds.includes(pair.locationId))
    return "Selectează mai întâi locația în accesul utilizatorului.";
  if (
    collection === "managementScopes" &&
    !draft.roles.includes(pair.divisionId === null ? "LOCATION_MANAGER" : "DIVISION_MANAGER")
  )
    return "Rolul ales nu permite această autoritate managerială.";
  const historical = snapshot?.accessConfiguration[collection].some(
    (row) => row.active && pairKey(row) === pairKey(pair),
  );
  const exists =
    catalog.locations.some((row) => row.id === pair.locationId) &&
    (pair.divisionId === null ||
      (catalog.divisions.some((row) => row.id === pair.divisionId) &&
        catalog.mappings.some(
          (row) => row.locationId === pair.locationId && row.divisionId === pair.divisionId,
        )));
  if (!exists) return "Locația, divizia sau asocierea nu mai există. Reîncarcă datele.";
  if (!historical && (!active || !pairContextActive(pair, catalog)))
    return "Accesul nou sau reactivat necesită un cont, o locație, o divizie și o asociere active.";
  return null;
}
export function accessDraftProblem(
  draft: AccessDraft,
  catalog: AccessCatalog,
  active: boolean,
  snapshot: AdminUserAccessStateDto | null,
): string | null {
  if (!draft.roles.length) return "Selectează cel puțin un tip de acces sau rol.";
  if (!draft.locationIds.length) return "Selectează cel puțin o locație.";
  if (
    draft.locationIds.some(
      (id) =>
        !snapshot?.locationIds.includes(id) &&
        !catalog.locations.some((row) => row.id === id && row.active),
    )
  )
    return "Locațiile noi trebuie să fie active.";
  if (
    draft.mode === "simple" &&
    draft.type === "DIVISION_MANAGER" &&
    draft.divisionIds.length !== 1
  )
    return "Selectează divizia administrată.";
  const desired = desiredAccess(draft);
  for (const collection of ["memberships", "managementScopes"] as const) {
    for (const pair of desired[collection]) {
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
  if (
    snapshot.accessConfiguration.memberships.some((row) => row.active) &&
    !desired.memberships.length
  )
    messages.push("Vei elimina toate atribuirile de lucru ale utilizatorului.");
  if (
    snapshot.accessConfiguration.managementScopes.some((row) => row.active) &&
    !desired.managementScopes.length
  )
    messages.push("Vei elimina toată autoritatea managerială configurată.");
  return messages.length ? `${messages.join(" ")} Continui salvarea?` : null;
}
export function locationLabel(id: string, catalog: AccessCatalog): string {
  const row = catalog.locations.find((item) => item.id === id);
  return row ? `${row.name}${row.active ? "" : " (inactivă)"}` : `Locație indisponibilă (${id})`;
}
export function divisionLabel(id: string | null, catalog: AccessCatalog): string {
  if (id === null) return "Toată locația";
  const row = catalog.divisions.find((item) => item.id === id);
  return row ? `${row.name}${row.active ? "" : " (inactivă)"}` : `Divizie indisponibilă (${id})`;
}
