import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigService } from "@nestjs/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { DatabaseService } from "../database/database.service";
import { maxActivePushSubscriptionsPerUser as limit } from "@barrels/contracts";
import { PushSubscriptionsRepository } from "./push-subscriptions.repository";
import { PushDeliveryRepository } from "./push-delivery.repository";

const harness = new PostgresTestHarness({
  allowRemote: false,
  prefixRoot: "bh103_push",
  sourceConnectionString: process.env.PUSH_LOCAL_POSTGRES_URL,
});

const engines = harness.target.allowed ? ["pglite", "postgres"] : ["pglite"];

describe.each(engines)("Push enrollment on disposable local %s", (engine) => {
  let created: CreatedPostgresTestDatabase | undefined;
  let directory: string | undefined;
  let db: DatabaseService;
  let repo: PushSubscriptionsRepository;

  beforeAll(async () => {
    if (engine === "postgres") created = await harness.createDatabase("bh103_push_lifecycle");
    else directory = mkdtempSync(join(tmpdir(), "push-lifecycle-"));
    db = new DatabaseService(new ConfigService({
      DATA_STORE: engine, DATABASE_URL: created?.connectionString,
      PGLITE_DATA_DIR: directory, API_SCHEMA_POLICY: "apply",
    }));
    await db.onModuleInit();
    repo = new PushSubscriptionsRepository(db);
  }, 30000);
  afterAll(async () => {
    if (created) await harness.closeAndDrop(created, [db]);
    if (directory) {
      await db.onApplicationShutdown();
      rmSync(directory, { recursive: true, force: true });
    }
  }, 15000);

  async function owner() {
    const id = randomUUID();
    await db.query(`INSERT INTO users(id,display_name,employee_code,secret_hash,roles,location_ids,active,created_at,updated_at)
      VALUES($1,'Synthetic',$2,'test:test','["STAFF"]','[]',true,now(),now())`, [id, `push.${id}`]);
    return id;
  }

  function device(userId: string) {
    return { userId, endpoint: `https://push.invalid/${randomUUID()}`, expirationTime: null,
      keys: { auth: randomUUID(), p256dh: randomUUID() } };
  }

  async function totals(userId: string) {
    const { rows } = await db.query<{ total: number; active: number; distinct_count: number }>(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE active)::int AS active,
      count(DISTINCT endpoint)::int AS distinct_count FROM push_subscriptions WHERE user_id=$1`, [userId]);
    if (!rows[0]) throw new Error("Missing subscription counts");
    return rows[0];
  }

  it("admits the eleventh through twentieth device, rejects the twenty-first and reuses the first", async () => {
    const user = await owner(), first = device(user);
    expect(await repo.save(first)).toBe("created");
    await db.query("UPDATE push_subscriptions SET created_at=now()-interval '2 years' WHERE user_id=$1", [user]);
    for (let n = 2; n <= 20; n++) {
      expect(await repo.save(device(user))).toBe("created");
      if (n === 11) expect((await totals(user)).active).toBe(11);
    }
    expect(await repo.save(device(user))).toBe("limit");
    expect(await repo.save(first)).toBe("updated");
    expect(await totals(user)).toEqual({ total: 20, active: 20, distinct_count: 20 });
    expect(await new PushSubscriptionsRepository(db).isActive(first.endpoint, user)).toBe(true);
  });

  it("serializes the last place across connections and preserves retries and other accounts", async () => {
    const user = await owner(), other = await owner();
    const first = device(user);
    await repo.save(first);
    for (let i = 1; i < limit - 1; i++) await repo.save(device(user));
    // Keep both inserts in flight long enough to expose a count-then-insert race.
    if (created) {
      await db.query(`CREATE FUNCTION delay_push_insert() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_sleep(0.15); RETURN NEW; END $$`);
      await db.query("CREATE TRIGGER slow_push BEFORE INSERT ON push_subscriptions FOR EACH ROW EXECUTE FUNCTION delay_push_insert()");
    }
    const candidates = [device(user), device(user)];
    const results = await Promise.all(candidates.map(input => repo.save(input)));
    if (created) await db.query("DROP TRIGGER slow_push ON push_subscriptions");
    expect(results.sort()).toEqual(["created", "limit"]);
    expect(await Promise.all([repo.save(first), repo.save(first)])).toEqual(["updated", "updated"]);
    expect(await repo.save({ ...first, userId: other })).toBe("conflict");
    expect(await repo.disable(first.endpoint, other)).toBe("foreign");
    expect(await repo.save(device(other))).toBe("created");
    expect(await totals(user)).toEqual({ total: limit, active: limit, distinct_count: limit });
    expect(await new PushSubscriptionsRepository(db).isActive(first.endpoint, user)).toBe(true);
  });

  it("uses only an explicit expiry to reclaim capacity and checks reactivation at the cap", async () => {
    const user = await owner(), old = device(user);
    await repo.save(old);
    for (let i = 1; i < limit; i++) await repo.save(device(user));
    await db.query("UPDATE push_subscriptions SET expiration_time=now() WHERE endpoint=$1", [old.endpoint]);
    expect(await repo.isActive(old.endpoint, user)).toBe(false);
    expect(await repo.save(device(user))).toBe("created");
    expect(await repo.save(old)).toBe("limit");
    expect(await totals(user)).toEqual({ total: limit + 1, active: limit, distinct_count: limit + 1 });
  });

  it("arbitrates reactivation, preserves disabled rows and never transfers an endpoint", async () => {
    const user = await owner(), other = await owner();
    const first = device(user), second = device(user);
    for (const input of [first, second]) {
      await repo.save(input);
      await repo.disable(input.endpoint, user);
    }
    for (let i = 0; i < limit - 1; i++) await repo.save(device(user));
    const results = await Promise.all([repo.save(first), repo.save(second)]);
    expect(results.sort()).toEqual(["limit", "updated"]);
    expect(await totals(user)).toEqual({ total: limit + 1, active: limit, distinct_count: limit + 1 });
    const newDevice = device(other);
    const third = await owner();
    const competing = await Promise.all([repo.save(newDevice), repo.save({ ...newDevice, userId: third })]);
    expect(competing.sort()).toEqual(["conflict", "created"]);
    expect((await totals(other)).total + (await totals(third)).total).toBe(1);
  });

  it.each([404, 410])("does not revive a provider-invalidated subscription (%i)", async code => {
    const user = await owner(), old = device(user), valid = device(user);
    await repo.save(old);
    await repo.save(valid);
    const event = randomUUID(), delivery = randomUUID(), worker = randomUUID();
    await db.query("INSERT INTO outbox_events(id,aggregate_id,event_type,occurred_at,payload) VALUES($1,$2,'test',now(),'{}')", [event, user]);
    const id = (await db.query(`INSERT INTO push_deliveries(id,outbox_event_id,subscription_id,status,lease_owner,lease_expires_at)
      SELECT $1,$2,id,'PROCESSING',$3,now()+interval '1 minute' FROM push_subscriptions WHERE endpoint=$4 RETURNING subscription_id`,
      [delivery, event, worker, old.endpoint])).rows[0]!.subscription_id;
    const deliveryRepo = new PushDeliveryRepository(db);
    await deliveryRepo.retryDelivery(delivery, id, worker, 30, 503, "HTTP_503");
    expect(await repo.isActive(old.endpoint, user)).toBe(true);
    await db.query("UPDATE push_deliveries SET status='PROCESSING',lease_owner=$1,lease_expires_at=now()+interval '1 minute' WHERE id=$2", [worker, delivery]);
    await deliveryRepo.markProviderGone(delivery, id, worker, code);
    expect(await repo.isActive(old.endpoint, user)).toBe(false);
    expect(await repo.save(old)).toBe("gone");
    expect(await repo.save({ ...old, userId: await owner() })).toBe("conflict");
    expect(await repo.isActive(valid.endpoint, user)).toBe(true);
    expect(await repo.save(device(user))).toBe("created");
    expect(await totals(user)).toEqual({ total: 3, active: 2, distinct_count: 3 });
  });
});
