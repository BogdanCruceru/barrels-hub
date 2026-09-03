import { describe, expect, it, vi } from "vitest";
import type { DatabaseService, DatabaseTransaction } from "../database/database.service";
import {
  AdminOrganizationRepository,
  CatalogCodeConflictError,
  LocationDivisionPairConflictError,
} from "./admin-organization.repository";

const locationRow = {
  active: true,
  code: "HQ",
  created_at: "2026-09-03T10:00:00.000Z",
  id: "20000000-0000-4000-8000-000000000001",
  name: "Headquarters",
  updated_at: "2026-09-03T10:00:00.000Z",
};

const locationDivisionRow = {
  active: true,
  created_at: "2026-09-03T10:00:00.000Z",
  division_id: "30000000-0000-4000-8000-000000000001",
  id: "40000000-0000-4000-8000-000000000001",
  location_id: "20000000-0000-4000-8000-000000000001",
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

  it("lists active and inactive mappings with stable ordering", async () => {
    const query = vi.fn(
      async (_text: string, _values: readonly unknown[] = []) =>
        ({ rows: [locationDivisionRow, { ...locationDivisionRow, active: false }] }) as never,
    );
    const repository = repositoryWithQuery(query);

    await expect(repository.listLocationDivisions()).resolves.toMatchObject([
      { active: true, divisionId: locationDivisionRow.division_id },
      { active: false, divisionId: locationDivisionRow.division_id },
    ]);
    expect(query.mock.calls[0]?.[0]).toContain("ORDER BY location_id, division_id, id");
    expect(query.mock.calls[0]?.[0]).not.toContain("WHERE active");
  });

  it("parameterizes pair reads and locks lifecycle reads", async () => {
    const query = vi.fn(
      async (_text: string, _values: readonly unknown[] = []) =>
        ({ rows: [locationDivisionRow] }) as never,
    );
    const transaction = { query } as unknown as DatabaseTransaction;
    const repository = repositoryWithQuery(vi.fn());

    await repository.findLocationDivisionByPair(
      locationDivisionRow.location_id,
      locationDivisionRow.division_id,
      transaction,
    );
    expect(query.mock.calls[0]?.[0]).toContain("location_id = $1 AND division_id = $2");
    expect(query.mock.calls[0]?.[1]).toEqual([
      locationDivisionRow.location_id,
      locationDivisionRow.division_id,
    ]);

    await repository.findLocationDivisionById(locationDivisionRow.id, transaction, true);
    expect(query.mock.calls[1]?.[0]).toContain("FOR UPDATE");
    expect(query.mock.calls[1]?.[1]).toEqual([locationDivisionRow.id]);
  });

  it("maps only the location-division pair unique constraint", async () => {
    const query = vi.fn(async () => {
      throw {
        code: "23505",
        constraint: "location_divisions_location_division_unique",
        detail: "raw database detail",
      };
    });
    const transaction = { query } as unknown as DatabaseTransaction;
    const repository = repositoryWithQuery(vi.fn());

    const caught = await repository
      .createLocationDivision(
        {
          divisionId: locationDivisionRow.division_id,
          id: crypto.randomUUID(),
          locationId: locationDivisionRow.location_id,
        },
        transaction,
      )
      .then(
        () => undefined,
        (error: unknown) => error,
      );

    expect(caught).toBeInstanceOf(LocationDivisionPairConflictError);
    expect(String(caught)).not.toContain("raw database detail");
  });

  it("updates only mapping active state and updated_at", async () => {
    const query = vi.fn(
      async (_text: string, _values: readonly unknown[] = []) =>
        ({ rows: [{ ...locationDivisionRow, active: false }] }) as never,
    );
    const transaction = { query } as unknown as DatabaseTransaction;
    const repository = repositoryWithQuery(vi.fn());

    await expect(
      repository.setLocationDivisionActive(locationDivisionRow.id, false, transaction),
    ).resolves.toMatchObject({
      active: false,
      divisionId: locationDivisionRow.division_id,
      id: locationDivisionRow.id,
      locationId: locationDivisionRow.location_id,
    });
    expect(query.mock.calls[0]?.[0]).toContain("SET active = $2, updated_at = now()");
    expect(query.mock.calls[0]?.[1]).toEqual([locationDivisionRow.id, false]);
  });
});
