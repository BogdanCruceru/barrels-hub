import type { AuthPrincipal, TaskDto, TaskReportNormalizedFilters, TaskStatus } from "@barrels/contracts";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DatabaseService, DatabaseTransaction } from "../database/database.service";
import { WorkRequestsRepository } from "../work-requests/work-requests.repository";
import { ReportingRepository } from "./reporting.repository";

const locationA = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const locationB = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02";
const assigneeA = "10000000-0000-4000-8000-000000000001";
const assigneeB = "10000000-0000-4000-8000-000000000002";
const divisionA = "40000000-0000-4000-8000-000000000001";
const divisionB = "40000000-0000-4000-8000-000000000002";
const missingDivision = "40000000-0000-4000-8000-000000000003";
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
    responsibleDivisionId: null,
    statuses: [],
    to: null,
    ...overrides,
  };
}

async function harness(): Promise<{ database: PGlite; repository: ReportingRepository; taskReader: WorkRequestsRepository }> {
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
    CREATE TABLE divisions (
      id uuid PRIMARY KEY,
      code text NOT NULL,
      name text NOT NULL,
      active boolean NOT NULL
    );
    CREATE TABLE tasks (
      id uuid PRIMARY KEY,
      source_request_id uuid NOT NULL,
      assignee_id uuid NOT NULL,
      location_id uuid NOT NULL,
      responsible_division_id uuid NULL REFERENCES divisions(id),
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
    enabled: true,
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
    taskReader: new WorkRequestsRepository(adapter as unknown as DatabaseService),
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
  responsibleDivisionId?: string | null;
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
       (id, source_request_id, assignee_id, location_id, payload, created_at, updated_at, due_at, blocked_review_at, responsible_division_id)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $6, $7, $8, $9)`,
    [
      input.id,
      sourceRequestId,
      assigneeId,
      locationId,
      JSON.stringify(payload),
      input.createdAt,
      input.dueAt ?? null,
      input.blockedReviewAt ?? null,
      input.responsibleDivisionId ?? null,
    ],
  );
}

async function seedDivisions(database: PGlite): Promise<void> {
  await database.query(
    `INSERT INTO divisions (id, code, name, active) VALUES
       ($1, 'TECHNICAL', 'Întreținere / Tehnic', true),
       ($2, 'FINANCE', 'Contabilitate / Financiar', false)`,
    [divisionA, divisionB],
  );
}

afterEach(async () => {
  await Promise.all(databases.map((database) => database.close()));
  databases = [];
});

describe("ReportingRepository SQL filters", () => {
  it("keeps all authorized rows local when any row in the closed cohort changed after its cutoff", async () => {
    const { database, repository, taskReader } = await harness();
    const from = "2026-10-01T00:00:00.000Z";
    const until = "2026-11-01T00:00:00.000Z";
    const first = "30000000-0000-4000-8000-000000000057";
    const complementary = "30000000-0000-4000-8000-000000000058";
    await seedTask(database, { id: first, code: "STABLE", createdAt: from, status: "RESOLVED" });
    await seedTask(database, { id: complementary, code: "OTHER", createdAt: from, status: "ASSIGNED" });
    await database.exec(`
      ALTER TABLE locations ADD COLUMN active boolean NOT NULL DEFAULT true;
      ALTER TABLE users ADD COLUMN roles jsonb NOT NULL DEFAULT '["EXECUTIVE_MANAGER"]'::jsonb;
      ALTER TABLE users ADD COLUMN location_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
      CREATE TABLE user_management_scopes (user_id uuid, location_id uuid, division_id uuid, active boolean);
      CREATE TABLE location_divisions (location_id uuid, division_id uuid, active boolean);
    `);
    await database.query("INSERT INTO users (id,display_name,active,location_ids) VALUES ($1,'Reviewer',true,jsonb_build_array($2::uuid))",
      [assigneeA, locationA]);
    const base = [{ id: first, locationId: locationA }, { id: complementary, locationId: locationA }] as TaskDto[];
    vi.spyOn(taskReader, "listReadableTasks").mockResolvedValue(base);
    const actor: AuthPrincipal = { userId: assigneeA, displayName: "Reviewer", roles: ["EXECUTIVE_MANAGER"], locationIds: [locationA] };
    const window = { locations: [locationA], from, until };
    const tx: DatabaseTransaction = { query: async (sql, values = []) => await database.query(sql, [...values] as never[]) as never };
    const readReport = () => repository.summarize({ effectiveLocationIds: [locationA], filters: filters(), generatedAt: until },
      [{ from, until }], [], [], null, tx, true);
    await expect(readReport()).resolves.toMatchObject([{ total: 2, contributions: expect.arrayContaining([
      { contributor: assigneeA, location: locationA, status: "RESOLVED" }, { contributor: assigneeA, location: locationA, status: "ASSIGNED" },
    ]) }]);
    await expect(taskReader.readAssistantTaskCohort(actor, 10, window)).resolves.toEqual({ tasks: base, complete: true });
    await database.query("UPDATE users SET roles='[\"STAFF\"]'::jsonb WHERE id=$1", [assigneeA]);
    await expect(taskReader.readAssistantTaskCohort(actor, 10, window)).resolves.toEqual({ tasks: base, complete: false });
    await database.query("UPDATE users SET roles='[\"EXECUTIVE_MANAGER\"]'::jsonb WHERE id=$1", [assigneeA]);
    await database.query("UPDATE tasks SET updated_at=$2 WHERE id=$1", [complementary, until]);
    await expect(readReport()).resolves.toMatchObject([{ total: 2, contributions: null }]);
    await expect(taskReader.readAssistantTaskCohort(actor, 10, window)).resolves.toEqual({ tasks: base, complete: false });
  });
  it("measures grouped resolution inside each observation cutoff and excludes a location outside the authorized cohort", async () => {
    const { database, repository } = await harness();
    const date = (day: number, hour: number) => "2026-09-" + String(day).padStart(2, "0") + "T" + String(hour).padStart(2, "0") + ":00:00.000Z";
    const cohorts = [{ from: date(2, 0), until: date(3, 0), observedUntil: date(2, 10) },
      { from: date(1, 0), until: date(2, 0), observedUntil: date(1, 10) }];
    const cases = [
      { day: 2, hour: 2 }, { day: 2, hour: 3 }, { day: 2, hour: 5 },
      { day: 1, hour: 4 }, { day: 1, hour: 6 }, { day: 1, hour: 8 },
      { day: 1, hour: 10 }, { day: 1, hour: 12 }, { day: 2, hour: 0 },
      { day: 1, hour: 2, locationId: locationB },
      { day: 2, hour: 9, status: "IN_PROGRESS" as const },
    ];
    for (const [index, item] of cases.entries()) {
      await seedTask(database, { id: "30000000-0000-4000-8000-" + String(index).padStart(12, "0"),
        code: "QA-" + index, createdAt: date(item.day, 1), status: item.status ?? "RESOLVED",
        locationId: item.locationId, payload: { resolvedAt: date(item.day, item.hour) } });
    }
    const tx: DatabaseTransaction = { query: async (sql, values = []) => await database.query(sql, [...values] as never[]) as never };
    const aggregates = await repository.summarize({ effectiveLocationIds: [locationA], filters: filters(), generatedAt },
      cohorts, ["location"], [], null, tx);
    expect(aggregates.map(row => row.groups)).toEqual([
      [{ dimension: "location", key: locationA, total: 5, overdue: 0, blocked: 0, measured: 3, resolutionHours: 2 }],
      [{ dimension: "location", key: locationA, total: 5, overdue: 0, blocked: 0, measured: 3, resolutionHours: 5 }],
    ]);
  });

  it.each([
    ["ALL", null, ["NULL", "B", "A"]],
    ["SPECIFIC", divisionA, ["A"]],
    ["UNASSIGNED", "UNASSIGNED", ["NULL"]],
  ] as const)("applies canonical Division %s to rows and count", async (_name, divisionFilter, codes) => {
    const { database, repository } = await harness();
    await seedDivisions(database);
    for (const [index, responsibleDivisionId] of [divisionA, divisionB, null].entries()) {
      await seedTask(database, {
        code: ["A", "B", "NULL"][index]!,
        createdAt: "2026-09-03T09:00:00.000Z",
        id: `30000000-0000-4000-8000-00000000000${index + 1}`,
        // Deliberately contradictory payload: the column, not the snapshot, is authoritative.
        payload: { responsibleDivisionId: divisionB, responsibleDivisionName: "Wrong snapshot" },
        responsibleDivisionId,
      });
    }

    const result = await repository.findTasks({
      effectiveLocationIds: [locationA],
      filters: filters({ responsibleDivisionId: divisionFilter }),
      generatedAt,
    });
    expect(result.total).toBe(codes.length);
    expect(result.items.map((item) => item.taskCode)).toEqual(codes);
    for (const item of result.items) {
      const expected = item.taskCode === "A"
        ? [divisionA, "TECHNICAL", "Întreținere / Tehnic"]
        : item.taskCode === "B"
          ? [divisionB, "FINANCE", "Contabilitate / Financiar"]
          : [null, null, null];
      expect([item.responsibleDivisionId, item.responsibleDivisionCode, item.responsibleDivisionName])
        .toEqual(expected);
    }
  });

  it("intersects Division with Location, status, assignee and date range without near-miss leaks", async () => {
    const { database, repository } = await harness();
    await seedDivisions(database);
    const variants: Array<Partial<SeedTask>> = [
      {},
      { locationId: locationB },
      { responsibleDivisionId: divisionB },
      { responsibleDivisionId: null },
      { status: "RESOLVED" },
      { assigneeId: assigneeB },
      { createdAt: "2026-09-02T10:00:00.000Z" },
      { createdAt: "2026-09-03T21:00:00.000Z" },
    ];
    for (const [index, overrides] of variants.entries()) {
      await seedTask(database, {
        assigneeId: assigneeA,
        code: `TASK-${index}`,
        createdAt: "2026-09-03T09:00:00.000Z",
        id: `30000000-0000-4000-8000-00000000000${index + 1}`,
        responsibleDivisionId: divisionA,
        status: "ASSIGNED",
        ...overrides,
      });
    }
    const result = await repository.findTasks({
      effectiveLocationIds: [locationA],
      filters: filters({
        assigneeId: assigneeA,
        from: "2026-09-03",
        locationIds: [locationA],
        responsibleDivisionId: divisionA,
        statuses: ["ASSIGNED"],
        to: "2026-09-03",
      }),
      generatedAt,
    });
    expect(result.total).toBe(1);
    expect(result.items.map((item) => item.taskCode)).toEqual(["TASK-0"]);
  });

  it("reports inactive Divisions and looks up canonical labels without memberships or mappings", async () => {
    const { database, repository } = await harness();
    await seedDivisions(database);
    await seedTask(database, {
      code: "INACTIVE-DIVISION",
      createdAt: "2026-09-03T09:00:00.000Z",
      id: "30000000-0000-4000-8000-000000000001",
      responsibleDivisionId: divisionB,
    });
    const result = await repository.findTasks({
      effectiveLocationIds: [locationA],
      filters: filters({ responsibleDivisionId: divisionB }),
      generatedAt,
    });
    expect(result.total).toBe(1);
    expect(result.items[0]).toMatchObject({
      responsibleDivisionId: divisionB,
      responsibleDivisionCode: "FINANCE",
      responsibleDivisionName: "Contabilitate / Financiar",
    });
    await expect(repository.findDivisionLabelById(divisionB)).resolves.toEqual({
      id: divisionB, code: "FINANCE", name: "Contabilitate / Financiar",
    });
    // Division A has no matching Tasks: label lookup must not depend on report rows.
    await expect(repository.findDivisionLabelById(divisionA)).resolves.toEqual({
      id: divisionA, code: "TECHNICAL", name: "Întreținere / Tehnic",
    });
  });

  it("returns zero rows and no label for a valid nonexistent Division UUID", async () => {
    const { database, repository } = await harness();
    await seedDivisions(database);
    await seedTask(database, {
      code: "OTHER-DIVISION",
      createdAt: "2026-09-03T09:00:00.000Z",
      id: "30000000-0000-4000-8000-000000000001",
      responsibleDivisionId: divisionA,
    });
    await expect(repository.findTasks({
      effectiveLocationIds: [locationA],
      filters: filters({ responsibleDivisionId: missingDivision }),
      generatedAt,
    })).resolves.toEqual({ items: [], total: 0 });
    await expect(repository.findDivisionLabelById(missingDivision)).resolves.toBeNull();
  });

  it("keeps Division count, page order and export rows identical without join multiplication", async () => {
    const { database, repository } = await harness();
    await seedDivisions(database);
    for (let index = 1; index <= 5; index += 1) {
      await seedTask(database, {
        code: `TASK-${index}`,
        createdAt: index === 1 ? "2026-09-03T10:00:00.000Z" : "2026-09-03T09:00:00.000Z",
        id: `30000000-0000-4000-8000-00000000000${index}`,
        responsibleDivisionId: index <= 3 ? divisionA : index === 4 ? divisionB : null,
      });
    }
    const query = {
      effectiveLocationIds: [locationA],
      filters: filters({ responsibleDivisionId: divisionA }),
      generatedAt,
    };
    const first = await repository.findTasks({ ...query, page: 1, pageSize: 2 });
    const second = await repository.findTasks({ ...query, page: 2, pageSize: 2 });
    const exported = await repository.findTasks({ ...query, maxRows: 10_000 });
    expect([first.total, second.total, exported.total]).toEqual([3, 3, 3]);
    expect(first.items.map((item) => item.taskCode)).toEqual(["TASK-1", "TASK-3"]);
    expect(second.items.map((item) => item.taskCode)).toEqual(["TASK-2"]);
    expect(exported.items).toEqual([...first.items, ...second.items]);
    const emptyPage = await repository.findTasks({ ...query, page: 3, pageSize: 2 });
    expect(emptyPage).toEqual({ items: [], total: 3 });
  });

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
