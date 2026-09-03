import { describe, expect, it, vi } from "vitest";
import type { DatabaseService, DatabaseTransaction } from "../database/database.service";
import {
  AdminUserMembershipsRepository,
  UserMembershipTripleConflictError,
} from "./admin-user-memberships.repository";

const now = "2026-09-03T10:00:00.000Z";
const userId = "10000000-0000-4000-8000-000000000002";
const locationId = "20000000-0000-4000-8000-000000000001";
const divisionId = "30000000-0000-4000-8000-000000000001";
const membershipId = "50000000-0000-4000-8000-000000000001";

const row = {
  active: true,
  created_at: now,
  division_id: divisionId,
  id: membershipId,
  location_id: locationId,
  updated_at: now,
  user_id: userId,
};

function createRepository() {
  const query = vi.fn();
  const transactionQuery = vi.fn();
  const transactionExecutor = { query: transactionQuery } as unknown as DatabaseTransaction;
  const transaction = vi.fn(
    async <Result>(work: (value: DatabaseTransaction) => Promise<Result>): Promise<Result> =>
      work(transactionExecutor),
  );
  const database = { query, transaction } as unknown as DatabaseService;
  return {
    query,
    repository: new AdminUserMembershipsRepository(database),
    transaction,
    transactionExecutor,
    transactionQuery,
  };
}

describe("AdminUserMembershipsRepository", () => {
  it("lists both states for one user in deterministic SQL order", async () => {
    const { query, repository } = createRepository();
    query.mockResolvedValue({
      rows: [row, { ...row, active: false, id: `${membershipId.slice(0, -1)}2` }],
    });

    const result = await repository.listByUserId(userId);

    expect(result.map((item) => item.active)).toEqual([true, false]);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("ORDER BY location_id, division_id, id"),
      [userId],
    );
  });

  it("uses parameterized triple lookup", async () => {
    const { query, repository } = createRepository();
    query.mockResolvedValue({ rows: [row] });

    await expect(repository.findByTriple(userId, locationId, divisionId)).resolves.toMatchObject({
      id: membershipId,
      userId,
    });
    expect(query).toHaveBeenCalledWith(expect.stringContaining("user_id = $1"), [
      userId,
      locationId,
      divisionId,
    ]);
  });

  it("locks a membership row for lifecycle changes", async () => {
    const { repository, transactionExecutor, transactionQuery } = createRepository();
    transactionQuery.mockResolvedValue({ rows: [row] });

    await repository.findByIdForUpdate(membershipId, transactionExecutor);

    expect(transactionQuery).toHaveBeenCalledWith(expect.stringContaining("FOR UPDATE"), [
      membershipId,
    ]);
  });

  it.each([
    ["user", "findUserById", userId],
    ["location", "findLocationById", locationId],
    ["division", "findDivisionById", divisionId],
  ] as const)("locks the %s state read when requested", async (_name, method, id) => {
    const { repository, transactionExecutor, transactionQuery } = createRepository();
    transactionQuery.mockResolvedValue({ rows: [{ active: true, id }] });

    if (method === "findUserById") {
      await repository.findUserById(id, transactionExecutor, true);
    } else {
      await repository[method](id, transactionExecutor, true);
    }

    expect(transactionQuery).toHaveBeenCalledWith(expect.stringContaining("FOR UPDATE"), [id]);
  });

  it("locks and validates the exact location-division pair", async () => {
    const { repository, transactionExecutor, transactionQuery } = createRepository();
    transactionQuery.mockResolvedValue({
      rows: [{ active: true, id: "40000000-0000-4000-8000-000000000001" }],
    });

    await repository.findLocationDivisionByPair(locationId, divisionId, transactionExecutor, true);

    expect(transactionQuery).toHaveBeenCalledWith(expect.stringContaining("FOR UPDATE"), [
      locationId,
      divisionId,
    ]);
  });

  it("inserts only into memberships with server-provided identity and active true", async () => {
    const { repository, transactionExecutor, transactionQuery } = createRepository();
    transactionQuery.mockResolvedValue({ rows: [row] });

    const saved = await repository.create(
      { divisionId, id: membershipId, locationId, userId },
      transactionExecutor,
    );

    expect(saved).toMatchObject({ active: true, id: membershipId, userId });
    expect(transactionQuery).toHaveBeenCalledWith(
      expect.stringMatching(/INSERT INTO user_location_divisions[\s\S]*true/i),
      [membershipId, userId, locationId, divisionId],
    );
    const sql = String(transactionQuery.mock.calls[0]?.[0]);
    expect(sql).not.toMatch(/UPDATE\s+users/i);
    expect(sql).not.toContain("location_ids");
  });

  it("maps only the v13 unique triple violation to a repository domain error", async () => {
    const { repository, transactionExecutor, transactionQuery } = createRepository();
    transactionQuery.mockRejectedValue(
      Object.assign(new Error("raw database detail"), {
        code: "23505",
        constraint: "user_location_divisions_user_location_division_unique",
      }),
    );

    await expect(
      repository.create({ divisionId, id: membershipId, locationId, userId }, transactionExecutor),
    ).rejects.toBeInstanceOf(UserMembershipTripleConflictError);
  });

  it("does not reinterpret unknown database errors", async () => {
    const { repository, transactionExecutor, transactionQuery } = createRepository();
    const databaseError = Object.assign(new Error("database unavailable"), { code: "08006" });
    transactionQuery.mockRejectedValue(databaseError);

    await expect(
      repository.create({ divisionId, id: membershipId, locationId, userId }, transactionExecutor),
    ).rejects.toBe(databaseError);
  });

  it("updates active and updated_at without changing the membership UUID", async () => {
    const { repository, transactionExecutor, transactionQuery } = createRepository();
    transactionQuery.mockResolvedValue({ rows: [{ ...row, active: false }] });

    await expect(
      repository.setActive(membershipId, false, transactionExecutor),
    ).resolves.toMatchObject({
      active: false,
      id: membershipId,
    });
    expect(transactionQuery).toHaveBeenCalledWith(expect.stringContaining("updated_at = now()"), [
      membershipId,
      false,
    ]);
  });

  it("delegates transactions to DatabaseService", async () => {
    const { repository, transaction, transactionExecutor } = createRepository();
    await expect(repository.transaction(async (value) => value)).resolves.toBe(transactionExecutor);
    expect(transaction).toHaveBeenCalledOnce();
  });
});
