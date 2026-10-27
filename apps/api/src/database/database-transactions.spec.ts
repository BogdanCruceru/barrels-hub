import type { PGlite } from "@electric-sql/pglite";
import { ConfigService } from "@nestjs/config";
import type { Pool } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminOrganizationRepository } from "../admin-organization/admin-organization.repository";
import { AdminOrganizationService } from "../admin-organization/admin-organization.service";
import { AdminUserManagementScopesRepository } from "../admin-user-management-scopes/admin-user-management-scopes.repository";
import { AdminUserManagementScopesService } from "../admin-user-management-scopes/admin-user-management-scopes.service";
import { AdminUserMembershipsRepository } from "../admin-user-memberships/admin-user-memberships.repository";
import { AdminUserMembershipsService } from "../admin-user-memberships/admin-user-memberships.service";
import { AuditService } from "../audit/audit.service";
import { AuthorizationService } from "../authorization/authorization.service";
import {
  scopeExecutive,
  scopeIds as ids,
  scopeTestDatabase,
  seedScopeFixture,
} from "../../test/management-scopes.fixture";
import { DatabaseService, type DatabaseTransaction } from "./database.service";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("PGlite shared transaction boundary", () => {
  let fixture: Awaited<ReturnType<typeof scopeTestDatabase>> | undefined;
  afterEach(async () => {
    vi.restoreAllMocks();
    await fixture?.cleanup();
    fixture = undefined;
  }, 60_000);

  it.each([
    ["create", "membership"],
    ["create", "organization"],
    ["deactivate", "membership"],
    ["deactivate", "organization"],
    ["activate", "membership"],
    ["activate", "organization"],
  ] as const)(
    "rolls back Scopes %s before %s can enter/commit",
    async (operation, otherModule) => {
      fixture = await scopeTestDatabase("pglite");
      const db = fixture.database;
      await seedScopeFixture(db);
      const scopesAudit = new AuditService(db);
      const otherAudit = new AuditService(db);
      const authorization = new AuthorizationService();
      const scopes = new AdminUserManagementScopesService(
        scopesAudit,
        authorization,
        new AdminUserManagementScopesRepository(db),
      );
      const memberships = new AdminUserMembershipsService(
        otherAudit,
        authorization,
        new AdminUserMembershipsRepository(db),
      );
      const organization = new AdminOrganizationService(
        otherAudit,
        authorization,
        new AdminOrganizationRepository(db),
      );
      const input = { locationId: ids.location, divisionId: ids.division };
      const saved =
        operation === "create" ? undefined : await scopes.create(ids.dm, input, scopeExecutive);
      if (operation === "activate") await scopes.deactivate(ids.dm, saved!.id, scopeExecutive);
      const snapshot = async () =>
        (await db.query("SELECT * FROM user_management_scopes ORDER BY id")).rows;
      const before = await snapshot();
      const beforeAudit = await scopesAudit.list();
      const paused = deferred();
      const release = deferred();
      const submitted = deferred();
      const trace: string[] = [];
      const record = scopesAudit.record.bind(scopesAudit);
      vi.spyOn(scopesAudit, "record").mockImplementation(async (...args) => {
        trace.push("A mutation finished");
        paused.resolve();
        await release.promise;
        // Stronger than failing before INSERT: both the mutation AND audit must roll back.
        await record(...args);
        trace.push("A audit failure");
        throw new Error("injected scope audit failure");
      });
      const a = (
        operation === "create"
          ? scopes.create(ids.dm, input, scopeExecutive)
          : scopes[operation](ids.dm, saved!.id, scopeExecutive)
      ).then(
        () => ({ error: undefined }),
        (error: unknown) => ({ error }),
      );
      await paused.promise;

      // Observe B's actual submission, not elapsed time or an arbitrary number of ticks.
      const transaction = db.transaction.bind(db);
      vi.spyOn(db, "transaction").mockImplementation(
        <T>(work: (tx: DatabaseTransaction) => Promise<T>) => {
          const pending = transaction(async (tx) => {
            trace.push("B entered");
            // A's rollback must already be complete when B obtains the connection.
            expect(
              (await tx.query("SELECT * FROM user_management_scopes ORDER BY id")).rows,
            ).toEqual(before);
            expect(
              (await tx.query("SELECT count(*)::int AS count FROM audit_events")).rows[0]?.count,
            ).toBe(beforeAudit.length);
            return work(tx);
          });
          submitted.resolve();
          return pending;
        },
      );
      const connection = (db as unknown as { pglite: PGlite }).pglite;
      const manualExec = vi.spyOn(connection, "exec");
      const b = (
        otherModule === "membership"
          ? memberships.create(ids.lm, input, scopeExecutive)
          : organization.createDivision({ code: "EXTRA", name: "Extra division" }, scopeExecutive)
      ).then(
        (value) => ({ value, error: undefined }),
        (error: unknown) => ({ value: undefined, error }),
      );
      try {
        await submitted.promise;
        expect(trace).toEqual(["A mutation finished"]);
        // Old DatabaseService.transaction issued B's BEGIN here on A's connection.
        expect(manualExec.mock.calls.some(([sql]) => /^(BEGIN|COMMIT|ROLLBACK)$/i.test(sql))).toBe(
          false,
        );
      } finally {
        release.resolve();
        await Promise.all([a, b]);
      }
      expect((await a).error).toEqual(new Error("injected scope audit failure"));
      expect((await b).error).toBeUndefined();
      expect((await b).value?.active).toBe(true);
      expect(trace).toEqual(["A mutation finished", "A audit failure", "B entered"]);
      expect(await snapshot()).toEqual(before);
      const audits = await otherAudit.list();
      expect(audits.filter((event) => event.action.startsWith("management_scope."))).toEqual(
        beforeAudit,
      );
      expect(audits).toHaveLength(beforeAudit.length + 1);
      if (otherModule === "membership") {
        expect(await memberships.list(ids.lm, scopeExecutive)).toHaveLength(1);
      } else {
        expect(
          (await organization.listDivisions(scopeExecutive)).some(
            (division) => division.code === "EXTRA",
          ),
        ).toBe(true);
      }
    },
    60_000,
  );

  it("keeps standalone queries outside another callback's rollback", async () => {
    fixture = await scopeTestDatabase("pglite");
    const db = fixture.database;
    const paused = deferred();
    const release = deferred();
    const a = db
      .transaction(async (tx) => {
        await tx.query(
          "INSERT INTO divisions (id, code, name) VALUES ('30000000-0000-4000-8000-000000000010', 'ROLLBACK', 'Rollback')",
        );
        paused.resolve();
        await release.promise;
        throw new Error("rollback");
      })
      .catch((error: unknown) => error);
    await paused.promise;
    const b = db.query(
      "INSERT INTO divisions (id, code, name) VALUES ('30000000-0000-4000-8000-000000000011', 'KEEP', 'Keep')",
    );
    const read = db.query("SELECT code FROM divisions ORDER BY code");
    release.resolve();
    expect(await a).toEqual(new Error("rollback"));
    await b;
    expect((await read).rows).toEqual([{ code: "KEEP" }]);
  }, 60_000);
});

describe("PostgreSQL transaction path (no connection required)", () => {
  it.each([false, true])(
    "keeps dedicated client, commit/rollback and release (failure=%s)",
    async (failure) => {
      const client = {
        query: vi.fn().mockResolvedValue({ rows: [{ value: 1 }] }),
        release: vi.fn(),
        on: vi.fn(),
        removeListener: vi.fn(),
      };
      const pool = { connect: vi.fn().mockResolvedValue(client), query: vi.fn() };
      const db = new DatabaseService(new ConfigService({ DATA_STORE: "postgres" }));
      (db as unknown as { pool: Pool }).pool = pool as unknown as Pool;
      const action = db.transaction(async (tx) => {
        await tx.query("SELECT $1 AS value", [1]);
        if (failure) throw new Error("pg failure");
        return 1;
      });
      if (failure) await expect(action).rejects.toThrow("pg failure");
      else expect(await action).toBe(1);
      expect(client.query.mock.calls).toEqual([
        ["BEGIN"],
        ["SELECT $1 AS value", [1]],
        [failure ? "ROLLBACK" : "COMMIT"],
      ]);
      expect(client.release).toHaveBeenCalledTimes(1);
      expect(pool.query).not.toHaveBeenCalled();
    },
  );

  it("does not serialize independent PostgreSQL clients", async () => {
    const clients = [0, 1].map(() => ({
      query: vi.fn().mockResolvedValue({ rows: [] }),
      release: vi.fn(),
      on: vi.fn(),
      removeListener: vi.fn(),
    }));
    const pool = {
      connect: vi.fn().mockResolvedValueOnce(clients[0]).mockResolvedValueOnce(clients[1]),
    };
    const db = new DatabaseService(new ConfigService({ DATA_STORE: "postgres" }));
    (db as unknown as { pool: Pool }).pool = pool as unknown as Pool;
    const enteredA = deferred();
    const releaseA = deferred();
    const enteredB = deferred();
    const a = db.transaction(async () => {
      enteredA.resolve();
      await releaseA.promise;
    });
    await enteredA.promise;
    const b = db.transaction(async () => {
      enteredB.resolve();
    });
    try {
      await enteredB.promise;
      await b;
      expect(clients[0]!.release).not.toHaveBeenCalled();
      expect(clients[1]!.release).toHaveBeenCalledTimes(1);
    } finally {
      releaseA.resolve();
      await Promise.all([a, b]);
    }
  });
});
