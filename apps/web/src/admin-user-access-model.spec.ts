import type { RoleCode } from "@barrels/contracts";
import { describe, expect, it } from "vitest";
import { accessDraftFromSnapshot, accessDraftProblem, newAccessDraft, sameConfiguration } from "./admin-user-access-model";
import { catalogFixture, snapshotFixture } from "./test/admin-users-fixture";

describe("The administrative editor preserves the exact configuration", () => {
  const roleSets: RoleCode[][] = [
    ["STAFF"], ["DIVISION_MANAGER"], ["LOCATION_MANAGER"], ["EXECUTIVE_MANAGER"], ["DEPARTMENT_MANAGER"],
    ["ACCOUNTING", "CASHIER", "TECHNICAL", "MARKETING", "WAREHOUSE_STAFF", "EXTERNAL_PARTNER"],
    ["DIVISION_MANAGER", "LOCATION_MANAGER", "DEPARTMENT_MANAGER", "ACCOUNTING"],
  ];

  it.each(roleSets.map(roles => ({ roles })))("round-trips $roles without implicit grants", ({ roles }) => {
    const catalog = catalogFixture();
    const [a, b, c] = catalog.locations;
    const [finance, food] = catalog.divisions;
    const access = {
      memberships: [{ locationId: a!.id, divisionId: finance!.id }, { locationId: c!.id, divisionId: food!.id }],
      managementScopes: [
        ...(roles.includes("DIVISION_MANAGER") ? [{ locationId: a!.id, divisionId: finance!.id }] : []),
        ...(roles.includes("LOCATION_MANAGER") ? [{ locationId: b!.id, divisionId: null }] : []),
      ],
    };
    const snapshot = { ...snapshotFixture(catalog, roles, access), locationIds: [a!.id, b!.id, c!.id] };
    const draft = accessDraftFromSnapshot(snapshot);
    expect(draft).toEqual({ roles, locationIds: snapshot.locationIds, configuration: access });
    expect(accessDraftProblem(draft, catalog, true, snapshot)).toBeNull();
  });

  it("only keeps bootstrap empty access for an unchanged configuration", () => {
    const catalog = catalogFixture();
    const state = { ...snapshotFixture(catalog, ["EXECUTIVE_MANAGER"], { memberships: [], managementScopes: [] }), locationIds: [] };
    const draft = accessDraftFromSnapshot(state);
    expect(accessDraftProblem(draft, catalog, true, state)).toBeNull();
    expect(accessDraftProblem(draft, catalog, false, state)).toMatch(/locație/);
    expect(accessDraftProblem(newAccessDraft(), catalog, true, null)).toMatch(/locație/);
  });

  it.each(["location", "division", "association", "account"] as const)("retains exact history when the %s is inactive", context => {
    const catalog = catalogFixture();
    const state = snapshotFixture(catalog);
    if (context === "location") catalog.locations[0]!.active = false;
    if (context === "division") catalog.divisions[0]!.active = false;
    if (context === "association") catalog.mappings[0]!.active = false;
    if (context === "account") state.active = false;
    const draft = accessDraftFromSnapshot(state);
    expect(accessDraftProblem(draft, catalog, state.active, state)).toBeNull();
    state.accessConfiguration.managementScopes[0]!.active = false;
    expect(accessDraftProblem(draft, catalog, state.active, state)).toMatch(/cont și un context activ/);
  });

  it("does not bypass missing parents, access, or the matching role", () => {
    const catalog = catalogFixture();
    const state = snapshotFixture(catalog);
    const draft = accessDraftFromSnapshot(state);
    const withoutAccess = { ...draft, locationIds: [catalog.locations[1]!.id] };
    expect(accessDraftProblem(withoutAccess, catalog, true, state)).toMatch(/accesul la locație/);
    expect(accessDraftProblem({ ...draft, roles: ["STAFF"] }, catalog, true, state)).toMatch(/rolul managerial/);
    catalog.mappings.shift();
    expect(accessDraftProblem(draft, catalog, true, state)).toMatch(/nu mai există/);
  });

  it("compares whole pairs and treats membership and scope as independent sets", () => {
    const catalog = catalogFixture();
    const pair = { locationId: catalog.locations[0]!.id, divisionId: catalog.divisions[0]!.id };
    const other = { ...pair, locationId: catalog.locations[1]!.id };
    const configured = { memberships: [other], managementScopes: [pair, other] };
    expect(sameConfiguration(configured, { ...configured, managementScopes: [other, pair] })).toBe(true);
    expect(sameConfiguration(configured, { ...configured, memberships: [pair] })).toBe(false);
  });
});
