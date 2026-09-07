import "reflect-metadata";
import { randomUUID } from "node:crypto";
import type { AuthPrincipal, RoleCode } from "@barrels/contracts";
import { GUARDS_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { ConfigService } from "@nestjs/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { AuditService, OutboxService } from "../audit/audit.service";
import { JwtAuthGuard } from "../auth/auth.guard";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService } from "../database/database.service";
import { OrganizationService } from "../organization/organization.service";
import { WorkRequestsController } from "./work-requests.controller";
import { WorkRequestsRepository } from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";

it("keeps the narrow catalog route behind the existing JWT guard", () => {
  expect(Reflect.getMetadata(GUARDS_METADATA, WorkRequestsController)).toContain(JwtAuthGuard);
  expect(Reflect.getMetadata(PATH_METADATA, WorkRequestsController.prototype.taskFilterOptions)).toBe("task-filter-options");
});

it("fails closed when no authoritative organization store is available", async () => {
  await expect(new WorkRequestsRepository().listTaskFilterCatalog(randomUUID())).rejects.toMatchObject({
    status: 503, response: { error: "task_filter_catalog_unavailable" },
  });
});

const harness = new PostgresTestHarness({
  allowRemote: false, prefixRoot: "bh103_taskcatalog",
  sourceConnectionString: process.env.BH103_TASK_READ_POSTGRES_URL,
});

describe.skipIf(!harness.target.allowed)("Task filter catalog authorization — real PostgreSQL", () => {
  let created: CreatedPostgresTestDatabase;
  let db: DatabaseService;
  let repo: WorkRequestsRepository;
  let controller: WorkRequestsController;
  beforeAll(async () => {
    created = await harness.createDatabase("bh103_taskcatalog_policy");
    db = new DatabaseService(new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: created.connectionString }));
    await db.onModuleInit();
    repo = new WorkRequestsRepository(db);
    controller = new WorkRequestsController(new WorkRequestsService(
      new AuditService(db), new AuthorizationService(), new OrganizationService(), new OutboxService(db), repo,
      new IdentityService(new ConfigService({ NODE_ENV: "test" }), db),
    ));
  }, 60_000);
  afterAll(async () => { if (created) await harness.closeAndDrop(created, [db]); }, 60_000);

  async function fixture(roles: RoleCode[] = ["STAFF"]) {
    const location = randomUUID(), zeroLocation = randomUUID(), outside = randomUUID();
    const division = randomUUID(), sibling = randomUUID(), outsideDivision = randomUUID();
    for (const [id, name] of [[location, "Synthetic home"], [zeroLocation, "Synthetic zero-Task corner"], [outside, "Private outside location"]] as const) {
      await db.query("INSERT INTO locations(id,code,name) VALUES($1,$2,$3)", [id, `L_${id.replaceAll("-", "").toUpperCase()}`, name]);
    }
    for (const [id, name] of [[division, "Synthetic technical team"], [sibling, "Synthetic service team"], [outsideDivision, "Private outside team"]] as const) {
      await db.query("INSERT INTO divisions(id,code,name) VALUES($1,$2,$3)", [id, `SECRET_${id.replaceAll("-", "").toUpperCase()}`, name]);
    }
    for (const [loc, div] of [[location, division], [zeroLocation, division], [zeroLocation, sibling], [outside, outsideDivision]]) {
      await db.query("INSERT INTO location_divisions(id,location_id,division_id) VALUES($1,$2,$3)", [randomUUID(), loc, div]);
    }
    const actor: AuthPrincipal = { userId: randomUUID(), displayName: "Synthetic actor", roles, locationIds: [location, zeroLocation] };
    await db.query(`INSERT INTO users(id,display_name,employee_code,secret_hash,roles,location_ids,active,created_at,updated_at)
      VALUES($1,'Private employee name',$2,'test:test',$3::jsonb,$4::jsonb,true,now(),now())`,
    [actor.userId, `catalog.${actor.userId}`, JSON.stringify(roles), JSON.stringify(actor.locationIds)]);
    const membership = async (loc = zeroLocation, div = division) => {
      await db.query("INSERT INTO user_location_divisions(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)", [randomUUID(), actor.userId, loc, div]);
    };
    const scope = async (loc = zeroLocation, div: string | null = division) => {
      await db.query("INSERT INTO user_management_scopes(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)", [randomUUID(), actor.userId, loc, div]);
    };
    return { actor, location, zeroLocation, outside, division, sibling, outsideDivision, membership, scope };
  }

  it("ordinary users receive active locations and only their mapped memberships, with zero Tasks", async () => {
    const f = await fixture();
    await f.membership();
    await f.membership(f.zeroLocation, f.sibling);
    await f.membership(f.outside, f.outsideDivision);
    const result = await controller.taskFilterOptions(f.actor);
    expect(result.locations.map(x => x.id).sort()).toEqual([f.location, f.zeroLocation].sort());
    expect(result.divisions.map(x => x.id).sort()).toEqual([f.division, f.sibling].sort());
    expect(await repo.listReadableTasks(f.actor)).toEqual([]);
    expect(JSON.stringify(result)).not.toMatch(/SECRET_|Private|employee|roles|code|users/);
    expect(Object.keys(result).sort()).toEqual(["divisions", "locations"]);
    for (const option of [...result.locations, ...result.divisions]) expect(Object.keys(option).sort()).toEqual(["id", "name"]);
  });

  it("does not give an ordinary user management visibility from a scope row alone", async () => {
    const f = await fixture();
    await f.scope(f.zeroLocation, null);
    expect((await controller.taskFilterOptions(f.actor)).divisions).toEqual([]);
  });

  it("Executive sees all active mapped Divisions in current allowed locations without memberships", async () => {
    const f = await fixture(["EXECUTIVE_MANAGER"]);
    const result = await controller.taskFilterOptions({ ...f.actor, locationIds: [f.outside] });
    expect(result.locations.map(x => x.id).sort()).toEqual([f.location, f.zeroLocation].sort());
    expect(result.divisions.map(x => x.id).sort()).toEqual([f.division, f.sibling].sort());
    expect(result.divisions.some(x => x.id === f.outsideDivision)).toBe(false);
  });

  it("Location Manager needs active location-wide scope and cannot disclose cross-location scopes", async () => {
    const f = await fixture(["LOCATION_MANAGER"]);
    await f.scope(f.location, f.division); // Division-specific scope does not grant LM authority.
    await f.scope(f.outside, null);
    expect((await controller.taskFilterOptions(f.actor)).divisions).toEqual([]);
    await f.scope(f.zeroLocation, null);
    expect((await controller.taskFilterOptions(f.actor)).divisions.map(x => x.id).sort()).toEqual([f.division, f.sibling].sort());
    await db.query("UPDATE user_management_scopes SET active=false WHERE user_id=$1", [f.actor.userId]);
    expect((await controller.taskFilterOptions(f.actor)).divisions).toEqual([]);
  });

  it("Division Manager sees exact scope plus own memberships, never the sibling by role alone", async () => {
    const f = await fixture(["DIVISION_MANAGER"]);
    await f.scope();
    await f.scope(f.outside, f.outsideDivision);
    expect((await controller.taskFilterOptions(f.actor)).divisions.map(x => x.id)).toEqual([f.division]);
    await f.membership(f.zeroLocation, f.sibling);
    expect((await controller.taskFilterOptions(f.actor)).divisions.map(x => x.id).sort()).toEqual([f.division, f.sibling].sort());
    await db.query("UPDATE user_management_scopes SET active=false WHERE user_id=$1", [f.actor.userId]);
    expect((await controller.taskFilterOptions(f.actor)).divisions.map(x => x.id)).toEqual([f.sibling]);
  });

  it("uses current identity and role data rather than stale or elevated principal claims", async () => {
    const f = await fixture();
    expect((await controller.taskFilterOptions({ ...f.actor, roles: ["EXECUTIVE_MANAGER"], locationIds: [f.outside] })).divisions).toEqual([]);
    await f.membership();
    await db.query("UPDATE users SET location_ids='[]'::jsonb WHERE id=$1", [f.actor.userId]);
    expect(await controller.taskFilterOptions(f.actor)).toEqual({ locations: [], divisions: [] });
    expect(await controller.taskFilterOptions({ ...f.actor, userId: randomUUID() })).toEqual({ locations: [], divisions: [] });
  });

  it.each(["user", "location", "division", "mapping", "membership"])("excludes inactive %s immediately", async kind => {
    const f = await fixture();
    await f.membership();
    expect((await controller.taskFilterOptions(f.actor)).divisions).toHaveLength(1);
    if (kind === "user") await db.query("UPDATE users SET active=false WHERE id=$1", [f.actor.userId]);
    if (kind === "location") await db.query("UPDATE locations SET active=false WHERE id=$1", [f.zeroLocation]);
    if (kind === "division") await db.query("UPDATE divisions SET active=false WHERE id=$1", [f.division]);
    if (kind === "mapping") await db.query("UPDATE location_divisions SET active=false WHERE location_id=$1", [f.zeroLocation]);
    if (kind === "membership") await db.query("UPDATE user_location_divisions SET active=false WHERE user_id=$1", [f.actor.userId]);
    const result = await controller.taskFilterOptions(f.actor);
    expect(result.divisions).toEqual([]);
    if (kind === "user") expect(result.locations).toEqual([]);
    if (kind === "location") expect(result.locations.map(x => x.id)).toEqual([f.location]);
  });
});
