import type { TaskReportNormalizedFilters, TaskStatus } from "@barrels/contracts";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it } from "vitest";
import type { DatabaseService, DatabaseTransaction } from "../database/database.service";
import { ReportingRepository } from "./reporting.repository";

const locationA = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const locationB = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02";
const assigneeA = "10000000-0000-4000-8000-000000000001";
const assigneeB = "10000000-0000-4000-8000-000000000002";
const generatedAt = "2026-09-03T10:00:00.000Z";

let databases: PGlite[] = [];

function filters(
  overrides: Partial<TaskReportNormalizedFilters> = {},
): TaskReportNormalizedFilters {
  return {
    assigneeId: null,
    blocked: "ALL",
    codePrefix: null,
    dateField: "createdAt",
    from: null,
    locationIds: [],
    overdue: "ALL",
    statuses: [],
    to: null,
    ...overrides,
  };
}

async function harness(): Promise<{ database: PGlite; repository: ReportingRepository }> {
  const database = new PGlite();
  databases.push(database);
  await database.exec(`
    CREATE TABLE locations (
      id uuid PRIMARY KEY,
      code text NOT NULL,
      name text NOT NULL
    );
    CREATE TABLE users (
      id uuid PRIMARY KEY,
      display_name text NOT NULL,
      active boolean NOT NULL
    );
    CREATE TABLE tasks (
      id uuid PRIMARY KEY,
      source_request_id uuid NOT NULL,
      assignee_id uuid NOT NULL,
      location_id uuid NOT NULL,
      payload jsonb NOT NULL,
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL,
      due_at timestamptz NULL,
      blocked_review_at timestamptz NULL
    );
  `);
  await database.query(
    `INSERT INTO locations (id, code, name) VALUES
       ($1, 'BP', 'Barrels Pub'),
       ($2, 'RN', 'Restaurant Nava')`,
    [locationA, locationB],
  );

  const executor: DatabaseTransaction = {
    query: async (text, values = []) =>
      (await database.query(text, [...values] as never[])) as never,
  };
  const adapter = {
    query: executor.query,
    transaction: async <Result>(
      work: (transaction: DatabaseTransaction) => Promise<Result>,
    ): Promise<Result> => {
      await database.exec("BEGIN");
      try {
        const result = await work(executor);
        await database.exec("COMMIT");
        return result;
      } catch (error) {
        await database.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return {
    database,
    repository: new ReportingRepository(adapter as unknown as DatabaseService),
  };
}

interface SeedTask {
  assigneeId?: string;
  assigneeName?: string;
  blockedReviewAt?: string | null;
  code: string;
  createdAt: string;
  dueAt?: string | null;
  id: string;
  locationId?: string;
  payload?: Record<string, unknown>;
  sourceRequestCode?: string;
  status?: TaskStatus;
}

async function seedTask(database: PGlite, input: SeedTask): Promise<void> {
  const assigneeId = input.assigneeId ?? assigneeA;
  const locationId = input.locationId ?? locationA;
  const sourceRequestId = input.id.replace(/^3/, "2");
  const payload = {
    assigneeId,
    assigneeName: input.assigneeName ?? "Executant snapshot",
    code: input.code,
    createdAt: input.createdAt,
    description: `Descriere ${input.code}`,
    id: input.id,
    locationId,
    sourceRequestCode: input.sourceRequestCode ?? `REQ-${input.code}`,
    sourceRequestId,
    status: input.status ?? "ASSIGNED",
    title: `Titlu ${input.code}`,
    updatedAt: input.createdAt,
    ...input.payload,
  };
  await database.query(
    `INSERT INTO tasks
       (id, source_request_id, assignee_id, location_id, payload, created_at, updated_at, due_at, blocked_review_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $6, $7, $8)`,
    [
      input.id,
      sourceRequestId,
      assigneeId,
      locationId,
      JSON.stringify(payload),
      input.createdAt,
      input.dueAt ?? null,
      input.blockedReviewAt ?? null,
    ],
  );
}

afterEach(async () => {
  await Promise.all(databases.map((database) => database.close()));
  databases = [];
});

describe("ReportingRepository SQL filters", () => {
  it("maps every allowlisted lifecycle date field, including adminClosedAt to closedAt", async () => {
    const { database, repository } = await harness();
    const lifecycleAt = "2026-08-20T10:30:00.000Z";
    await seedTask(database, {
      code: "TASK-DATES",
      createdAt: lifecycleAt,
      dueAt: lifecycleAt,
      id: "30000000-0000-4000-8000-000000000001",
      payload: {
        closedAt: lifecycleAt,
        reopenedAt: lifecycleAt,
        resolvedAt: lifecycleAt,
        verifiedAt: lifecycleAt,
      },
    });

    for (const dateField of [
      "createdAt",
      "dueAt",
      "resolvedAt",
      "verifiedAt",
      "adminClosedAt",
      "reopenedAt",
    ] as const) {
      const result = await repository.findTasks({
        effectiveLocationIds: [locationA],
        filters: filters({ dateField, from: "2026-08-20", to: "2026-08-20" }),
        generatedAt,
      });
      expect(
        result.items.map((row) => row.taskCode),
        dateField,
      ).toEqual(["TASK-DATES"]);
    }
  });

  it("treats malformed legacy payload timestamps as non-matches instead of crashing", async () => {
    const { database, repository } = await harness();
    await seedTask(database, {
      code: "VALID",
      createdAt: "2026-08-20T10:30:00.000Z",
      id: "30000000-0000-4000-8000-000000000001",
      payload: { resolvedAt: "2026-08-20T10:30:00.000Z" },
    });
    await seedTask(database, {
      code: "MALFORMED",
      createdAt: "2026-08-20T10:30:00.000Z",
      id: "30000000-0000-4000-8000-000000000002",
      payload: { resolvedAt: "2026-02-30T10:30:00.000Z" },
    });

    const result = await repository.findTasks({
      effectiveLocationIds: [locationA],
      filters: filters({ dateField: "resolvedAt", from: "2026-08-20", to: "2026-08-20" }),
      generatedAt,
    });
    expect(result.items.map((item) => item.taskCode)).toEqual(["VALID"]);
  });

  it.each([
    [
      "winter",
      "2026-01-15",
      "2026-01-14T22:00:00.000Z",
      "2026-01-15T21:59:59.000Z",
      "2026-01-15T22:00:00.000Z",
    ],
    [
      "summer",
      "2026-07-15",
      "2026-07-14T21:00:00.000Z",
      "2026-07-15T20:59:59.000Z",
      "2026-07-15T21:00:00.000Z",
    ],
    [
      "DST transition",
      "2026-03-29",
      "2026-03-28T22:00:00.000Z",
      "2026-03-29T20:59:59.000Z",
      "2026-03-29T21:00:00.000Z",
    ],
  ])("uses the half-open Europe/Bucharest %s day", async (_name, day, lower, last, upper) => {
    const { database, repository } = await harness();
    await seedTask(database, {
      code: "LOWER",
      createdAt: lower,
      id: "30000000-0000-4000-8000-000000000001",
    });
    await seedTask(database, {
      code: "LAST",
      createdAt: last,
      id: "30000000-0000-4000-8000-000000000002",
    });
    await seedTask(database, {
      code: "UPPER",
      createdAt: upper,
      id: "30000000-0000-4000-8000-000000000003",
    });

    const result = await repository.findTasks({
      effectiveLocationIds: [locationA],
      filters: filters({ from: day, to: day }),
      generatedAt,
    });
    expect(result.items.map((row) => row.taskCode).sort()).toEqual(["LAST", "LOWER"]);
  });

  it("applies lower-only and exclusive upper-only period bounds", async () => {
    const { database, repository } = await harness();
    await seedTask(database, {
      code: "BEFORE",
      createdAt: "2026-01-14T21:59:59.000Z",
      id: "30000000-0000-4000-8000-000000000001",
    });
    await seedTask(database, {
      code: "LOWER",
      createdAt: "2026-01-14T22:00:00.000Z",
      id: "30000000-0000-4000-8000-000000000002",
    });
    await seedTask(database, {
      code: "UPPER",
      createdAt: "2026-01-15T22:00:00.000Z",
      id: "30000000-0000-4000-8000-000000000003",
    });

    const fromOnly = await repository.findTasks({
      effectiveLocationIds: [locationA],
      filters: filters({ from: "2026-01-15" }),
      generatedAt,
    });
    expect(fromOnly.items.map((item) => item.taskCode)).toEqual(["UPPER", "LOWER"]);

    const toOnly = await repository.findTasks({
      effectiveLocationIds: [locationA],
      filters: filters({ to: "2026-01-15" }),
      generatedAt,
    });
    expect(toOnly.items.map((item) => item.taskCode)).toEqual(["LOWER", "BEFORE"]);
  });

  it("implements exact overdue and NOT_OVERDUE runtime semantics", async () => {
    const { database, repository } = await harness();
    const past = "2026-09-03T09:59:59.000Z";
    const future = "2026-09-03T10:00:01.000Z";
    const statuses: TaskStatus[] = [
      "ASSIGNED",
      "ACKNOWLEDGED",
      "IN_PROGRESS",
      "BLOCKED",
      "RESOLVED",
      "ADMIN_CLOSED",
    ];
    for (const [index, status] of statuses.entries()) {
      await seedTask(database, {
        code: status,
        createdAt: "2026-09-01T10:00:00.000Z",
        dueAt: past,
        id: `30000000-0000-4000-8000-00000000000${index + 1}`,
        status,
      });
    }
    await seedTask(database, {
      code: "FUTURE",
      createdAt: "2026-09-01T10:00:00.000Z",
      dueAt: future,
      id: "30000000-0000-4000-8000-000000000007",
    });
    await seedTask(database, {
      code: "NO-DUE",
      createdAt: "2026-09-01T10:00:00.000Z",
      id: "30000000-0000-4000-8000-000000000008",
    });

    const overdue = await repository.findTasks({
      effectiveLocationIds: [locationA],
      filters: filters({ overdue: "OVERDUE" }),
      generatedAt,
    });
    expect(overdue.items.map((row) => row.status).sort()).toEqual([
      "ACKNOWLEDGED",
      "ASSIGNED",
      "IN_PROGRESS",
    ]);
    expect(overdue.items.every((row) => row.overdue)).toBe(true);

    const notOverdue = await repository.findTasks({
      effectiveLocationIds: [locationA],
      filters: filters({ overdue: "NOT_OVERDUE" }),
      generatedAt,
    });
    expect(notOverdue.total).toBe(5);
    expect(notOverdue.items.every((row) => !row.overdue)).toBe(true);

    const blocked = await repository.findTasks({
      effectiveLocationIds: [locationA],
      filters: filters({ blocked: "BLOCKED" }),
      generatedAt,
    });
    expect(blocked.items.map((row) => row.status)).toEqual(["BLOCKED"]);

    const notBlocked = await repository.findTasks({
      effectiveLocationIds: [locationA],
      filters: filters({ blocked: "NOT_BLOCKED" }),
      generatedAt,
    });
    expect(notBlocked.total).toBe(7);
    expect(notBlocked.items.every((row) => row.status !== "BLOCKED")).toBe(true);
  });

  it("combines location, status, assignee, literal code prefix and blocked filters", async () => {
    const { database, repository } = await harness();
    await seedTask(database, {
      assigneeId: assigneeA,
      code: "TASK-100%SAFE",
      createdAt: "2026-09-03T09:00:00.000Z",
      id: "30000000-0000-4000-8000-000000000001",
      status: "BLOCKED",
    });
    await seedTask(database, {
      assigneeId: assigneeA,
      code: "TASK-100XSAFE",
      createdAt: "2026-09-03T09:01:00.000Z",
      id: "30000000-0000-4000-8000-000000000002",
      status: "BLOCKED",
    });
    await seedTask(database, {
      assigneeId: assigneeA,
      code: "OTHER",
      createdAt: "2026-09-03T09:00:30.000Z",
      id: "30000000-0000-4000-8000-000000000005",
      sourceRequestCode: "TASK-100%SOURCE",
      status: "BLOCKED",
    });
    await seedTask(database, {
      assigneeId: assigneeB,
      code: "TASK-100%OTHER",
      createdAt: "2026-09-03T09:02:00.000Z",
      id: "30000000-0000-4000-8000-000000000003",
      status: "BLOCKED",
    });
    await seedTask(database, {
      assigneeId: assigneeA,
      code: "TASK-100%REMOTE",
      createdAt: "2026-09-03T09:03:00.000Z",
      id: "30000000-0000-4000-8000-000000000004",
      locationId: locationB,
      status: "BLOCKED",
    });

    const result = await repository.findTasks({
      effectiveLocationIds: [locationA],
      filters: filters({
        assigneeId: assigneeA,
        blocked: "BLOCKED",
        codePrefix: "TASK-100%",
        statuses: ["BLOCKED"],
      }),
      generatedAt,
    });
    expect(result.items.map((row) => row.taskCode)).toEqual(["OTHER", "TASK-100%SAFE"]);
  });

  it("returns a full total with deterministic descending pagination and empty results", async () => {
    const { database, repository } = await harness();
    for (let index = 1; index <= 3; index += 1) {
      await seedTask(database, {
        code: `TASK-${index}`,
        createdAt: "2026-09-03T09:00:00.000Z",
        id: `30000000-0000-4000-8000-00000000000${index}`,
      });
    }
    const first = await repository.findTasks({
      effectiveLocationIds: [locationA],
      filters: filters(),
      generatedAt,
      page: 1,
      pageSize: 2,
    });
    expect(first.total).toBe(3);
    expect(first.items.map((row) => row.taskCode)).toEqual(["TASK-3", "TASK-2"]);

    const second = await repository.findTasks({
      effectiveLocationIds: [locationA],
      filters: filters(),
      generatedAt,
      page: 2,
      pageSize: 2,
    });
    expect(second.items.map((row) => row.taskCode)).toEqual(["TASK-1"]);

    const empty = await repository.findTasks({
      effectiveLocationIds: [locationB],
      filters: filters(),
      generatedAt,
    });
    expect(empty).toEqual({ items: [], total: 0 });
  });

  it("returns scoped historical assignees, including inactive and deleted users without personal fields", async () => {
    const { database, repository } = await harness();
    await database.query(
      "INSERT INTO users (id, display_name, active) VALUES ($1, 'Nume curent', false)",
      [assigneeA],
    );
    await seedTask(database, {
      assigneeId: assigneeA,
      assigneeName: "Nume snapshot vechi",
      code: "TASK-A",
      createdAt: "2026-09-03T08:00:00.000Z",
      id: "30000000-0000-4000-8000-000000000001",
    });
    await seedTask(database, {
      assigneeId: assigneeB,
      assigneeName: "Executant șters",
      code: "TASK-B",
      createdAt: "2026-09-03T09:00:00.000Z",
      id: "30000000-0000-4000-8000-000000000002",
    });
    await seedTask(database, {
      assigneeId: "10000000-0000-4000-8000-000000000003",
      assigneeName: "Altă locație",
      code: "TASK-C",
      createdAt: "2026-09-03T09:00:00.000Z",
      id: "30000000-0000-4000-8000-000000000003",
      locationId: locationB,
    });

    const options = await repository.listAssigneeOptions([locationA]);
    expect(options).toEqual([
      { active: null, id: assigneeB, name: "Executant șters" },
      { active: false, id: assigneeA, name: "Nume curent" },
    ]);
    expect(Object.keys(options[0] ?? {}).sort()).toEqual(["active", "id", "name"]);
  });
});
