import { describe, expect, it, vi } from "vitest";
import type { DatabaseService, DatabaseTransaction } from "../database/database.service";
import {
  AdminUserManagementScopesRepository,
  ManagementScopeConflictError,
} from "./admin-user-management-scopes.repository";

function fixture() {
  const query = vi.fn().mockResolvedValue({ rows: [] });
  const transaction = { query } as unknown as DatabaseTransaction;
  const database = {
    query,
    transaction: async <T>(work: (tx: DatabaseTransaction) => Promise<T>) => work(transaction),
  } as unknown as DatabaseService;
  return { query, transaction, repository: new AdminUserManagementScopesRepository(database) };
}
describe("Management Scopes repository query boundaries", () => {
  it("uses null-safe parameterized scope identity lookup", async () => {
    const { repository, query } = fixture();
    await repository.findByTriple("user", "location", null);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("scope.division_id IS NOT DISTINCT FROM $3::uuid"),
      ["user", "location", null],
    );
  });
  it("locks only the scope row across the nullable Division join", async () => {
    const { repository, query, transaction } = fixture();
    await repository.findByIdForUpdate("scope", transaction);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("FOR UPDATE OF scope"), ["scope"]);
  });
  it("locks authoritative user roles/access and active organization context in the provided transaction", async () => {
    const { repository, query, transaction } = fixture();
    await repository.findUserById("user", transaction, true);
    await repository.findLocationById("location", transaction);
    await repository.findDivisionById("division", transaction);
    await repository.findLocationDivisionByPair("location", "division", transaction);
    expect(query.mock.calls.every(([sql]) => String(sql).includes("FOR UPDATE"))).toBe(true);
    expect(query.mock.calls[0]?.[0]).toContain("roles, location_ids");
    expect(query.mock.calls[3]?.[1]).toEqual(["location", "division"]);
  });
  it.each([
    "user_management_scopes_specific_unique",
    "user_management_scopes_location_wide_unique",
  ])("maps only approved unique conflict %s", async (constraint) => {
    const { repository, query, transaction } = fixture();
    query.mockRejectedValue({ code: "23505", constraint });
    await expect(
      repository.create(
        { id: "scope", userId: "user", locationId: "location", divisionId: null },
        transaction,
      ),
    ).rejects.toBeInstanceOf(ManagementScopeConflictError);
  });
  it("does not disguise an unrelated database failure", async () => {
    const { repository, query, transaction } = fixture();
    const failure = { code: "08006" };
    query.mockRejectedValue(failure);
    await expect(
      repository.create(
        { id: "scope", userId: "user", locationId: "location", divisionId: null },
        transaction,
      ),
    ).rejects.toBe(failure);
  });
  it("updates only configuration active state/timestamp, never identity or memberships", async () => {
    const { repository, query, transaction } = fixture();
    await repository.setActive("scope", false, transaction);
    expect(query.mock.calls[0]).toEqual([
      "UPDATE user_management_scopes SET active = $2, updated_at = now() WHERE id = $1",
      ["scope", false],
    ]);
    expect(query.mock.calls.map(([sql]) => String(sql)).join("\n")).not.toMatch(
      /user_location_divisions|UPDATE users|DELETE/,
    );
  });
});
