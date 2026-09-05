import { randomUUID } from "node:crypto";
import { type AuthPrincipal, roleCodes } from "@barrels/contracts";
import { HttpException } from "@nestjs/common";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AuditService } from "../audit/audit.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { AdminUserManagementScopesRepository } from "./admin-user-management-scopes.repository";
import { AdminUserManagementScopesService } from "./admin-user-management-scopes.service";
import {
  scopeBusinessSnapshot,
  scopeExecutive,
  scopeIds as ids,
  scopePostgresHarness,
  scopeTestDatabase,
  seedScopeFixture,
} from "../../test/management-scopes.fixture";

for (const engine of ["pglite", "postgres"] as const) {
  describe.skipIf(engine === "postgres" && !scopePostgresHarness.target.allowed)(
    `Management Scope service/repository ${engine}`,
    () => {
      let fixture: Awaited<ReturnType<typeof scopeTestDatabase>>;
      let service: AdminUserManagementScopesService;
      let audit: AuditService;
      const input = { locationId: ids.location, divisionId: ids.division };
      beforeAll(async () => {
        fixture = await scopeTestDatabase(engine);
        await seedScopeFixture(fixture.database);
      }, 60_000);
      afterAll(async () => {
        await fixture?.cleanup();
      }, 60_000);
      beforeEach(async () => {
        const db = fixture.database;
        await db.query("DELETE FROM audit_events");
        await db.query("DELETE FROM user_management_scopes");
        await db.query("UPDATE users SET active = true, location_ids = $1::jsonb", [
          JSON.stringify([ids.location]),
        ]);
        await db.query("UPDATE users SET roles = '[\"DIVISION_MANAGER\"]'::jsonb WHERE id = $1", [
          ids.dm,
        ]);
        await db.query("UPDATE users SET roles = '[\"LOCATION_MANAGER\"]'::jsonb WHERE id = $1", [
          ids.lm,
        ]);
        await db.query("UPDATE locations SET active = true");
        await db.query("UPDATE divisions SET active = true");
        await db.query("UPDATE location_divisions SET active = true");
        audit = new AuditService(db);
        service = new AdminUserManagementScopesService(
          audit,
          new AuthorizationService(),
          new AdminUserManagementScopesRepository(db),
        );
      });

      async function rejectUnchanged(
        action: () => Promise<unknown>,
        status: number,
        code?: string,
      ) {
        const before = await fixture.database.query(
          "SELECT * FROM user_management_scopes ORDER BY id",
        );
        const audits = await audit.list();
        let failure: unknown;
        try {
          await action();
        } catch (error) {
          failure = error;
        }
        expect(failure).toBeInstanceOf(HttpException);
        expect((failure as HttpException).getStatus()).toBe(status);
        if (code) expect((failure as HttpException).getResponse()).toMatchObject({ error: code });
        expect(
          (await fixture.database.query("SELECT * FROM user_management_scopes ORDER BY id")).rows,
        ).toEqual(before.rows);
        expect(await audit.list()).toEqual(audits);
      }

      it.each([false, true])(
        "creates, lists and audits a valid scope (location-wide=%s), without membership or legacy changes",
        async (wide) => {
          const userId = wide ? ids.lm : ids.dm;
          const divisionId = wide ? null : ids.division;
          const before = await scopeBusinessSnapshot(fixture.database);
          const saved = await service.create(userId, { ...input, divisionId }, scopeExecutive);
          expect(saved).toEqual({
            id: expect.any(String),
            userId,
            locationId: ids.location,
            locationCode: "BP",
            locationName: "Barrels Pub",
            divisionId,
            divisionCode: wide ? null : "FOOD",
            divisionName: wide ? null : "Food",
            active: true,
            createdAt: expect.any(String),
            updatedAt: expect.any(String),
          });
          expect(await service.list(userId, scopeExecutive)).toEqual([saved]);
          expect(await service.list(wide ? ids.dm : ids.lm, scopeExecutive)).toEqual([]);
          const events = await audit.list();
          expect(events).toHaveLength(1);
          expect(events[0]).toMatchObject({
            action: "management_scope.created",
            actorId: ids.executive,
            resourceId: saved.id,
            resourceType: "management_scope",
            metadata: {
              userId,
              locationId: ids.location,
              divisionId,
              previousActive: null,
              active: true,
            },
          });
          expect(await scopeBusinessSnapshot(fixture.database)).toEqual(before);
        },
      );

      it.each(roleCodes.filter((role) => role !== "EXECUTIVE_MANAGER"))(
        "denies every API action, including own scopes, for %s",
        async (role) => {
          const saved = await service.create(ids.dm, input, scopeExecutive);
          const actor: AuthPrincipal = { ...scopeExecutive, userId: ids.dm, roles: [role] };
          for (const action of [
            () => service.list(ids.dm, actor),
            () => service.create(ids.dm, input, actor),
            () => service.deactivate(ids.dm, saved.id, actor),
            () => service.activate(ids.dm, saved.id, actor),
          ])
            await rejectUnchanged(action, 403);
        },
      );

      it.each(roleCodes.filter((role) => role !== "DIVISION_MANAGER"))(
        "rejects a specific scope for incompatible target role %s",
        async (role) => {
          await fixture.database.query("UPDATE users SET roles = $1::jsonb WHERE id = $2", [
            JSON.stringify([role]),
            ids.dm,
          ]);
          await rejectUnchanged(
            () => service.create(ids.dm, input, scopeExecutive),
            409,
            "management_scope_role_incompatible",
          );
        },
      );

      it.each(roleCodes.filter((role) => role !== "LOCATION_MANAGER"))(
        "rejects a location-wide scope for incompatible target role %s",
        async (role) => {
          await fixture.database.query("UPDATE users SET roles = $1::jsonb WHERE id = $2", [
            JSON.stringify([role]),
            ids.lm,
          ]);
          await rejectUnchanged(
            () => service.create(ids.lm, { ...input, divisionId: null }, scopeExecutive),
            409,
            "management_scope_role_incompatible",
          );
        },
      );

      it("accepts either shape only through a compatible role on a multi-role user", async () => {
        await fixture.database.query(
          'UPDATE users SET roles = \'["DIVISION_MANAGER","LOCATION_MANAGER"]\'::jsonb WHERE id = $1',
          [ids.dm],
        );
        const specific = await service.create(ids.dm, input, scopeExecutive);
        const wide = await service.create(ids.dm, { ...input, divisionId: null }, scopeExecutive);
        expect(specific.id).not.toBe(wide.id);
        expect(await service.list(ids.dm, scopeExecutive)).toHaveLength(2);
      });

      const invalidStates = [
        [
          "inactive target",
          "UPDATE users SET active = false WHERE id = $1",
          ids.dm,
          "user_inactive",
        ],
        [
          "missing legacy access",
          "UPDATE users SET location_ids = '[]'::jsonb WHERE id = $1",
          ids.dm,
          "location_access_missing",
        ],
        [
          "role changed",
          "UPDATE users SET roles = '[\"STAFF\"]'::jsonb WHERE id = $1",
          ids.dm,
          "role_incompatible",
        ],
        [
          "inactive location",
          "UPDATE locations SET active = false WHERE id = $1",
          ids.location,
          "parent_inactive",
        ],
        [
          "inactive division",
          "UPDATE divisions SET active = false WHERE id = $1",
          ids.division,
          "parent_inactive",
        ],
        [
          "inactive mapping",
          "UPDATE location_divisions SET active = false WHERE id = $1",
          ids.mapping,
          "mapping_unavailable",
        ],
      ] as const;
      it.each(invalidStates)(
        "rejects create and reactivation with %s; deactivation remains possible",
        async (_name, sql, id, code) => {
          const saved = await service.create(ids.dm, input, scopeExecutive);
          await fixture.database.query(sql, [id]);
          const inactive = await service.deactivate(ids.dm, saved.id, scopeExecutive);
          expect(inactive.active).toBe(false);
          await rejectUnchanged(
            () => service.activate(ids.dm, saved.id, scopeExecutive),
            409,
            `management_scope_${code}`,
          );
          await rejectUnchanged(
            () => service.create(ids.dm, input, scopeExecutive),
            409,
            `management_scope_${code}`,
          );
        },
      );

      it("rejects a nonexistent mapping, without inserting a new scope", async () => {
        await rejectUnchanged(
          () => service.create(ids.dm, { ...input, divisionId: ids.otherDivision }, scopeExecutive),
          409,
          "management_scope_mapping_unavailable",
        );
      });
      it("returns not found for unknown user and canonical division", async () => {
        await rejectUnchanged(
          () => service.list(randomUUID(), scopeExecutive),
          404,
          "user_not_found",
        );
        await rejectUnchanged(
          () => service.create(randomUUID(), input, scopeExecutive),
          404,
          "user_not_found",
        );
        await rejectUnchanged(
          () => service.create(ids.dm, { ...input, divisionId: randomUUID() }, scopeExecutive),
          404,
          "division_not_found",
        );
      });
      it("rejects a nonexistent location even if legacy JSON contains its UUID", async () => {
        const missing = randomUUID();
        await fixture.database.query("UPDATE users SET location_ids = $1::jsonb WHERE id = $2", [
          JSON.stringify([missing]),
          ids.dm,
        ]);
        await rejectUnchanged(
          () => service.create(ids.dm, { ...input, locationId: missing }, scopeExecutive),
          404,
          "location_not_found",
        );
      });

      it.each([null, ids.division])(
        "preserves identity and emits exactly one audit per transition for division=%s",
        async (divisionId) => {
          const userId = divisionId === null ? ids.lm : ids.dm;
          const saved = await service.create(userId, { ...input, divisionId }, scopeExecutive);
          await rejectUnchanged(
            () => service.create(userId, { ...input, divisionId }, scopeExecutive),
            409,
            "management_scope_already_active",
          );
          await service.deactivate(userId, saved.id, scopeExecutive);
          await rejectUnchanged(
            () => service.deactivate(userId, saved.id, scopeExecutive),
            409,
            "management_scope_already_inactive",
          );
          await rejectUnchanged(
            () => service.create(userId, { ...input, divisionId }, scopeExecutive),
            409,
            "management_scope_inactive_exists",
          );
          const inactive = await service.list(userId, scopeExecutive);
          expect(inactive).toHaveLength(1);
          expect(inactive[0]).toMatchObject({ id: saved.id, active: false });
          const active = await service.activate(userId, saved.id, scopeExecutive);
          expect(active).toMatchObject({ id: saved.id, createdAt: saved.createdAt, active: true });
          await rejectUnchanged(
            () => service.activate(userId, saved.id, scopeExecutive),
            409,
            "management_scope_already_active",
          );
          const events = await audit.list();
          expect(events.map((event) => event.action)).toEqual([
            "management_scope.created",
            "management_scope.deactivated",
            "management_scope.reactivated",
          ]);
          expect(events[1]?.metadata).toEqual({
            userId,
            locationId: ids.location,
            divisionId,
            previousActive: true,
            active: false,
          });
          expect(events[2]?.metadata).toEqual({
            userId,
            locationId: ids.location,
            divisionId,
            previousActive: false,
            active: true,
          });
        },
      );

      it.each(["activate", "deactivate"] as const)(
        "rejects BOLA and unknown scope on %s",
        async (method) => {
          const saved = await service.create(ids.dm, input, scopeExecutive);
          await rejectUnchanged(
            () => service[method](ids.lm, saved.id, scopeExecutive),
            404,
            "management_scope_not_found",
          );
          await rejectUnchanged(
            () => service[method](ids.dm, randomUUID(), scopeExecutive),
            404,
            "management_scope_not_found",
          );
        },
      );

      it.each([
        { ...input, locationId: "bad" },
        { ...input, divisionId: "bad" },
        { locationId: ids.location },
        { ...input, active: false },
        { ...input, userId: ids.lm },
      ])("rejects invalid or extra create fields", async (body) => {
        await rejectUnchanged(
          () => service.create(ids.dm, body, scopeExecutive),
          400,
          "validation_failed",
        );
      });
      it("validates URL UUIDs", async () => {
        await rejectUnchanged(() => service.list("bad", scopeExecutive), 400);
        await rejectUnchanged(() => service.create("bad", input, scopeExecutive), 400);
        await rejectUnchanged(() => service.activate(ids.dm, "bad", scopeExecutive), 400);
        await rejectUnchanged(() => service.deactivate("bad", randomUUID(), scopeExecutive), 400);
      });

      it.each(["create", "deactivate", "activate"] as const)(
        "rolls back scope and an already-inserted audit event if %s audit fails",
        async (method) => {
          const saved =
            method !== "create" ? await service.create(ids.dm, input, scopeExecutive) : undefined;
          if (method === "activate") await service.deactivate(ids.dm, saved!.id, scopeExecutive);
          const before = (
            await fixture.database.query("SELECT * FROM user_management_scopes ORDER BY id")
          ).rows;
          const beforeAudit = await audit.list();
          const record = audit.record.bind(audit);
          vi.spyOn(audit, "record").mockImplementation(async (...args) => {
            await record(...args);
            throw new Error("controlled audit failure");
          });
          await expect(
            method === "create"
              ? service.create(ids.dm, input, scopeExecutive)
              : service[method](ids.dm, saved!.id, scopeExecutive),
          ).rejects.toThrow("controlled audit failure");
          expect(
            (await fixture.database.query("SELECT * FROM user_management_scopes ORDER BY id")).rows,
          ).toEqual(before);
          expect(await audit.list()).toEqual(beforeAudit);
        },
      );

      it.each([null, ids.division])(
        "serializes duplicate creates without duplicate audit for division=%s",
        async (divisionId) => {
          const userId = divisionId === null ? ids.lm : ids.dm;
          const results = await Promise.allSettled([
            service.create(userId, { ...input, divisionId }, scopeExecutive),
            service.create(userId, { ...input, divisionId }, scopeExecutive),
          ]);
          expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
          expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
          expect(await service.list(userId, scopeExecutive)).toHaveLength(1);
          expect(await audit.list()).toHaveLength(1);
        },
      );
    },
  );
}
