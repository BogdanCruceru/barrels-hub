import { randomUUID } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { AdminCreateUserInput, AuthPrincipal } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  PostgresTestHarness,
  type CreatedPostgresTestDatabase,
} from "../../test/postgres-test-harness";
import { AuditService } from "../audit/audit.service";
import { AdminOrganizationRepository } from "../admin-organization/admin-organization.repository";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService } from "../database/database.service";
import { OrganizationService } from "../organization/organization.service";
import { AdminUsersService } from "./admin-users.service";

const location = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const otherLocation = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02";
const harness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_admin",
  sourceConnectionString: process.env.BH103_ADMIN_ATOMIC_POSTGRES_URL,
});
function input(): AdminCreateUserInput {
  return {
    active: true,
    displayName: "Synthetic admin atomicity",
    employeeCode: `atomic.${randomUUID().slice(0, 8)}`,
    secret: "4826",
    roles: ["STAFF"],
    locationIds: [location],
  };
}

for (const engine of ["pglite", "postgres"] as const) {
  describe.skipIf(engine === "postgres" && !harness.target.allowed)(
    `Admin Users atomicity — ${engine}`,
    () => {
      let db: DatabaseService;
      let created: CreatedPostgresTestDatabase | undefined;
      let pgliteDirectory: string | undefined;
      beforeAll(async () => {
        if (engine === "postgres") created = await harness.createDatabase("bh103_admin_atomic");
        else pgliteDirectory = mkdtempSync(join(realpathSync(tmpdir()), "bh-admin-atomic-"));
        db = new DatabaseService(
          new ConfigService({
            DATA_STORE: engine,
            DATABASE_URL: created?.connectionString,
            PGLITE_DATA_DIR: pgliteDirectory,
          }),
        );
        await db.onModuleInit();
      }, 60_000);
      afterAll(async () => {
        if (created) await harness.closeAndDrop(created, [db]);
        else await db?.onApplicationShutdown();
        if (pgliteDirectory) {
          const target = realpathSync(pgliteDirectory);
          if (dirname(target) !== realpathSync(tmpdir())) throw new Error("unsafe_test_cleanup");
          rmSync(target, { recursive: true, force: true });
        }
      }, 60_000);
      afterEach(() => vi.restoreAllMocks());

      async function fixture() {
        const identity = new IdentityService(new ConfigService({ NODE_ENV: "test" }), db);
        const admin = await identity.createUser({ ...input(), roles: ["EXECUTIVE_MANAGER"] });
        const principal: AuthPrincipal = {
          userId: admin.id,
          displayName: admin.displayName,
          roles: admin.roles,
          locationIds: admin.locationIds,
        };
        const audit = new AuditService(db);
        const service = new AdminUsersService(
          audit,
          new AuthorizationService(),
          identity,
          new OrganizationService(),
          undefined,
          new AdminOrganizationRepository(db),
        );
        const auditRows = async () =>
          (await db.query("SELECT * FROM audit_events WHERE actor_id = $1", [admin.id])).rows;
        return { identity, admin, principal, audit, service, auditRows };
      }

      it("commits one user and one audit on the same executor, preserving uniqueness", async () => {
        const f = await fixture(),
          payload = input();
        const pool = vi.spyOn(db, "query");
        const audit = vi.spyOn(f.audit, "record");
        const saved = await f.service.create(payload, f.principal);
        expect(pool).not.toHaveBeenCalled();
        expect(audit).toHaveBeenCalledTimes(1);
        expect(audit.mock.calls[0]?.[1]).toHaveProperty("query");
        expect(saved).toMatchObject({ active: true, roles: ["STAFF"], locationIds: [location] });
        expect(
          (await db.query("SELECT id FROM users WHERE employee_code = $1", [payload.employeeCode]))
            .rows,
        ).toEqual([{ id: saved.id }]);
        expect(await f.auditRows()).toMatchObject([
          { action: "user.created", resource_id: saved.id },
        ]);
        await expect(f.service.create(payload, f.principal)).rejects.toThrow("deja folosit");
        expect(await f.auditRows()).toHaveLength(1);
      });

      it("rolls back the inserted user AND inserted audit on a late audit failure", async () => {
        const f = await fixture(),
          payload = input();
        const record = f.audit.record.bind(f.audit);
        let observedUser = false,
          observedAudit = false;
        vi.spyOn(f.audit, "record").mockImplementation(async (event, transaction) => {
          if (!transaction) throw new Error("missing_transaction");
          observedUser =
            (await transaction.query("SELECT id FROM users WHERE id = $1", [event.resourceId])).rows
              .length === 1;
          const saved = await record(event, transaction);
          observedAudit =
            (await transaction.query("SELECT id FROM audit_events WHERE id = $1", [saved.id])).rows
              .length === 1;
          throw new Error("test_only_late_audit_failure");
        });
        await expect(f.service.create(payload, f.principal)).rejects.toThrow(
          "test_only_late_audit_failure",
        );
        expect(observedUser && observedAudit).toBe(true);
        expect(
          (await db.query("SELECT id FROM users WHERE employee_code = $1", [payload.employeeCode]))
            .rows,
        ).toHaveLength(0);
        expect(await f.auditRows()).toHaveLength(0);
      });

      it("commits update, deactivate and reactivate with their audits", async () => {
        const f = await fixture(),
          original = await f.identity.createUser(input());
        const pool = vi.spyOn(db, "query");
        const audit = vi.spyOn(f.audit, "record");
        const changed = await f.service.update(
          original.id,
          {
            ...original,
            active: false,
            displayName: "Changed synthetic",
            roles: ["LOCATION_MANAGER"],
            locationIds: [otherLocation],
          },
          f.principal,
        );
        expect(pool).not.toHaveBeenCalled();
        expect(audit.mock.calls[0]?.[1]).toHaveProperty("query");
        expect(changed).toMatchObject({
          active: false,
          roles: ["LOCATION_MANAGER"],
          locationIds: [otherLocation],
        });
        expect(await f.identity.findAdminUser(original.id)).toEqual(changed);
        expect(await f.auditRows()).toMatchObject([
          {
            action: "user.updated",
            metadata: {
              previousActive: true,
              previousRoles: ["STAFF"],
              previousLocationIds: [location],
            },
          },
        ]);
        const active = await f.service.update(
          original.id,
          { ...changed, active: true },
          f.principal,
        );
        expect(active.active).toBe(true);
        expect(await f.auditRows()).toHaveLength(2);
      });

      it("restores the exact full user row including authorization and secret/lock fields on audit failure", async () => {
        const f = await fixture(),
          original = await f.identity.createUser(input());
        await db.query(
          "UPDATE users SET failed_login_attempts=3, locked_until='2030-01-01T00:00:00Z' WHERE id=$1",
          [original.id],
        );
        const before = (await db.query("SELECT * FROM users WHERE id=$1", [original.id])).rows;
        const record = f.audit.record.bind(f.audit);
        let observedMutation = false;
        vi.spyOn(f.audit, "record").mockImplementation(async (event, transaction) => {
          if (!transaction) throw new Error("missing_transaction");
          const row = (await transaction.query("SELECT * FROM users WHERE id=$1", [original.id]))
            .rows[0];
          observedMutation =
            row?.active === false &&
            JSON.stringify(row.roles) === '["LOCATION_MANAGER"]' &&
            row.secret_hash !== before[0]?.secret_hash &&
            row.failed_login_attempts === 0;
          await record(event, transaction);
          throw new Error("test_only_late_audit_failure");
        });
        await expect(
          f.service.update(
            original.id,
            {
              ...original,
              active: false,
              displayName: "Changed synthetic",
              roles: ["LOCATION_MANAGER"],
              locationIds: [otherLocation],
              secret: "9517",
            },
            f.principal,
          ),
        ).rejects.toThrow("test_only_late_audit_failure");
        expect(observedMutation).toBe(true);
        expect((await db.query("SELECT * FROM users WHERE id=$1", [original.id])).rows).toEqual(
          before,
        );
        expect(await f.auditRows()).toHaveLength(0);
      });

      it("rejects a stale Executive principal after persisted authority revocation without mutation/audit", async () => {
        const f = await fixture(),
          payload = input();
        await f.identity.updateUser(f.admin.id, { ...f.admin, roles: ["STAFF"] });
        await expect(f.service.create(payload, f.principal)).rejects.toThrow();
        expect(
          (await db.query("SELECT id FROM users WHERE employee_code=$1", [payload.employeeCode]))
            .rows,
        ).toHaveLength(0);
        expect(await f.auditRows()).toHaveLength(0);
      });

      it("serializes duplicate concurrent creates to one user and one audit", async () => {
        const f = await fixture(),
          payload = input();
        const results = await Promise.allSettled([
          f.service.create(payload, f.principal),
          f.service.create(payload, f.principal),
        ]);
        expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
        expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
        expect(
          (await db.query("SELECT id FROM users WHERE employee_code=$1", [payload.employeeCode]))
            .rows,
        ).toHaveLength(1);
        expect(await f.auditRows()).toHaveLength(1);
      });
    },
  );
}
