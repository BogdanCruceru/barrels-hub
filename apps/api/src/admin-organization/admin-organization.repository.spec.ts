import { describe, expect, it, vi } from "vitest";
import type { DatabaseService, DatabaseTransaction } from "../database/database.service";
import {
  AdminOrganizationRepository,
  CatalogCodeConflictError,
} from "./admin-organization.repository";

const locationRow = {
  active: true,
  code: "HQ",
  created_at: "2026-09-03T10:00:00.000Z",
  id: "20000000-0000-4000-8000-000000000001",
  name: "Headquarters",
  updated_at: "2026-09-03T10:00:00.000Z",
};

function repositoryWithQuery(query: ReturnType<typeof vi.fn>): AdminOrganizationRepository {
  return new AdminOrganizationRepository({ query } as unknown as DatabaseService);
}

describe("AdminOrganizationRepository", () => {
  it("lists active and inactive locations with stable ordering", async () => {
    const query = vi.fn(
      async (_text: string, _values: readonly unknown[] = []) =>
        ({ rows: [locationRow, { ...locationRow, active: false }] }) as never,
    );
    const repository = repositoryWithQuery(query);

    await expect(repository.listLocations()).resolves.toMatchObject([
      { active: true, code: "HQ" },
      { active: false, code: "HQ" },
    ]);
    expect(query.mock.calls[0]?.[0]).toContain("ORDER BY code, name, id");
    expect(query.mock.calls[0]?.[0]).not.toContain("WHERE active");
  });

  it("uses a row lock for lifecycle reads when requested", async () => {
    const query = vi.fn(
      async (_text: string, _values: readonly unknown[] = []) => ({ rows: [locationRow] }) as never,
    );
    const transaction = { query } as unknown as DatabaseTransaction;
    const repository = repositoryWithQuery(vi.fn());

    await repository.findLocationById(locationRow.id, transaction, true);

    expect(query.mock.calls[0]?.[0]).toContain("FOR UPDATE");
    expect(query.mock.calls[0]?.[1]).toEqual([locationRow.id]);
  });

  it.each([
    ["location", "locations_code_unique"],
    ["division", "divisions_code_unique"],
  ] as const)(
    "maps the %s code unique constraint without exposing SQL",
    async (kind, constraint) => {
      const query = vi.fn(async () => {
        throw { code: "23505", constraint, detail: "raw database detail" };
      });
      const transaction = { query } as unknown as DatabaseTransaction;
      const repository = repositoryWithQuery(vi.fn());
      const work =
        kind === "location"
          ? repository.createLocation(
              { code: "HQ", id: crypto.randomUUID(), name: "Headquarters" },
              transaction,
            )
          : repository.createDivision(
              { code: "OPS", id: crypto.randomUUID(), name: "Operations" },
              transaction,
            );

      const caught = await work.then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(caught).toBeInstanceOf(CatalogCodeConflictError);
      expect(caught).toMatchObject({ kind, message: `${kind}_code_conflict` });
      expect(String(caught)).not.toContain("raw database detail");
    },
  );

  it("keeps unknown database failures intact", async () => {
    const failure = { code: "23514", constraint: "locations_name_check" };
    const transaction = {
      query: vi.fn(async () => {
        throw failure;
      }),
    } as unknown as DatabaseTransaction;
    const repository = repositoryWithQuery(vi.fn());

    await expect(
      repository.createLocation(
        { code: "HQ", id: crypto.randomUUID(), name: "Headquarters" },
        transaction,
      ),
    ).rejects.toBe(failure);
  });
});
