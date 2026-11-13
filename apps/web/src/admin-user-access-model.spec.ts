import type { RoleCode } from "@barrels/contracts";
import { describe, expect, it } from "vitest";
import {
  accessDraftFromSnapshot,
  accessDraftProblem,
  activeAccess,
  changeAccessType,
  desiredAccess,
  losslessSimple,
  newAccessDraft,
  pairSelectionProblem,
  removalConfirmation,
} from "./admin-user-access-model";
import { catalogFixture, snapshotFixture } from "./test/admin-users-fixture";

describe("lossless Admin Users business presets", () => {
  it.each(["STAFF", "DIVISION_MANAGER", "LOCATION_MANAGER", "EXECUTIVE_MANAGER"] as const)(
    "round-trips %s without changing active pairs or optional functions",
    (type) => {
      const catalog = catalogFixture();
      const draft = {
        ...changeAccessType(newAccessDraft(), type),
        roles: [type, "ACCOUNTING"] as RoleCode[],
        locationIds: catalog.locations.slice(0, 3).map((row) => row.id),
        divisionIds: [catalog.divisions[0]!.id],
        assign: type === "DIVISION_MANAGER",
      };
      const snapshot = {
        ...snapshotFixture(catalog, draft.roles, desiredAccess(draft)),
        locationIds: draft.locationIds,
      };
      const loaded = accessDraftFromSnapshot(snapshot, catalog);
      expect(loaded.mode).toBe("simple");
      expect(loaded.roles).toEqual(draft.roles);
      expect(desiredAccess(loaded)).toEqual(desiredAccess(draft));
    },
  );
  it("refuses a staff cross-product with different work divisions at different locations", () => {
    const catalog = catalogFixture();
    const desired = {
      memberships: [
        { locationId: catalog.locations[0]!.id, divisionId: catalog.divisions[0]!.id },
        { locationId: catalog.locations[1]!.id, divisionId: catalog.divisions[1]!.id },
      ],
      managementScopes: [],
    };
    const snapshot = {
      ...snapshotFixture(catalog, ["STAFF"], desired),
      locationIds: catalog.locations.slice(0, 2).map((row) => row.id),
    };
    const draft = accessDraftFromSnapshot(snapshot, catalog);
    expect(draft.mode).toBe("advanced");
    expect(desiredAccess(draft)).toEqual(desired);
  });
  it("keeps Executive exceptional access in advanced mode without manufacturing or dropping it", () => {
    const catalog = catalogFixture();
    const snapshot = snapshotFixture(catalog, ["EXECUTIVE_MANAGER", "DIVISION_MANAGER"]);
    const draft = accessDraftFromSnapshot(snapshot, catalog);
    expect(draft.mode).toBe("advanced");
    expect(desiredAccess(draft)).toEqual(activeAccess(snapshot));
  });
  it("preserves a simple manager's additional current-access location by requiring advanced mode", () => {
    const catalog = catalogFixture();
    const snapshot = snapshotFixture(catalog);
    snapshot.locationIds.push(catalog.locations[1]!.id);
    const draft = accessDraftFromSnapshot(snapshot, catalog);
    expect(draft.mode).toBe("advanced");
    expect(desiredAccess(draft)).toEqual(activeAccess(snapshot));
  });
  it("does not simplify an explicitly customized draft unless the projection is exact", () => {
    const catalog = catalogFixture();
    const snapshot = snapshotFixture(catalog);
    const draft = accessDraftFromSnapshot(snapshot, catalog);
    const advanced = { ...draft, mode: "advanced" as const, advanced: desiredAccess(draft) };
    expect(losslessSimple(advanced, catalog, true)?.mode).toBe("simple");
    advanced.advanced.memberships.push({
      locationId: catalog.locations[0]!.id,
      divisionId: catalog.divisions[1]!.id,
    });
    expect(losslessSimple(advanced, catalog, true)).toBeNull();
  });
  it.each(["location", "division", "mapping", "user"])(
    "allows only same-active historical preservation under inactive %s",
    (parent) => {
      const catalog = catalogFixture();
      const snapshot = snapshotFixture(catalog);
      const pair = activeAccess(snapshot).managementScopes[0]!;
      if (parent === "location") catalog.locations[0]!.active = false;
      if (parent === "division") catalog.divisions[0]!.active = false;
      if (parent === "mapping") catalog.mappings[0]!.active = false;
      if (parent === "user") snapshot.active = false;
      const draft = accessDraftFromSnapshot(snapshot, catalog);
      expect(accessDraftProblem(draft, catalog, snapshot.active, snapshot)).toBeNull();
      expect(
        pairSelectionProblem(pair, "managementScopes", draft, catalog, snapshot.active, null),
      ).not.toBeNull();
      snapshot.accessConfiguration.managementScopes[0]!.active = false;
      expect(
        pairSelectionProblem(pair, "managementScopes", draft, catalog, snapshot.active, snapshot),
      ).not.toBeNull();
    },
  );
  it.each(["location", "role"])("historical preservation does not bypass final %s", (invariant) => {
    const catalog = catalogFixture();
    const snapshot = snapshotFixture(catalog);
    snapshot.active = false;
    const draft = accessDraftFromSnapshot(snapshot, catalog);
    if (invariant === "location") draft.locationIds = [catalog.locations[1]!.id];
    else draft.roles = ["STAFF"];
    expect(accessDraftProblem(draft, catalog, false, snapshot)).not.toBeNull();
  });
  it("keeps inactive rows as history and never treats them as preservation candidates", () => {
    const catalog = catalogFixture();
    const snapshot = snapshotFixture(catalog);
    snapshot.accessConfiguration.managementScopes[0]!.active = false;
    const draft = accessDraftFromSnapshot(snapshot, catalog);
    expect(desiredAccess(draft).managementScopes).toEqual([]);
    expect(removalConfirmation(snapshot, desiredAccess(draft))).toBeNull();
  });
  it("requires valid context for every pair rather than returning a valid subset", () => {
    const catalog = catalogFixture();
    const draft = {
      ...newAccessDraft(),
      locationIds: catalog.locations.slice(0, 3).map((row) => row.id),
      divisionIds: [catalog.divisions[0]!.id],
    };
    catalog.mappings[3]!.active = false;
    expect(desiredAccess(draft).memberships).toHaveLength(3);
    expect(accessDraftProblem(draft, catalog, true, null)).not.toBeNull();
  });
});
