import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CommunicationMediaService } from "./communication-media.service";
import type { AttachmentRuntime } from "../attachments/attachment-runtime.provider";
import { Client } from "pg";
import { migrateLegacyDevTestSchema } from "../database/migrate-devtest-v19";
import { AuthorizationService } from "../authorization/authorization.service";
import { PushDeliveryService } from "../push/push-delivery.service";
import { PushDeliveryConfig } from "../push/push-delivery.config";
import { PushDeliveryRepository } from "../push/push-delivery.repository";
import { PushRecipientResolver } from "../push/push-recipient-resolver";
import { type PushPayload, type RecipientCriteria } from "@barrels/contracts";
import {
  PostgresTestHarness,
  type CreatedPostgresTestDatabase,
} from "../../test/postgres-test-harness";
import { DatabaseService } from "../database/database.service";
import { CommunicationService, latestSignalSql, unreadThreadsSql } from "./communication.service";
import { createCleanBaseline, applyV17, classifySchema } from "../database/database-initialization";
import { applySchemaMigrationV18 } from "../database/schema-v18";
import { applySchemaMigrationV19 } from "../database/schema-v19";
import { applySchemaMigrationV20 } from "../database/schema-v20";
import { applySchemaMigrationV21 } from "../database/schema-v21";
import { applySchemaMigrationV22 } from "../database/schema-v22";
import { type SchemaExecutor } from "../database/schema-contract";
import { verifySchemaMigrationV23 } from "../database/schema-v23";

const source = process.env.BH103_V14_POSTGRES_URL;
const harness = new PostgresTestHarness({
  prefixRoot: "bh103_b",
  allowRemote: false,
  sourceConnectionString: source,
});
const ids = Array.from({ length: 502 }, () => randomUUID());
const [owner, peer, executive, outsider] = ids as [string, string, string, string, ...string[]];
const empty: RecipientCriteria = {
  all: false,
  people: [],
  roles: [],
  locations: [],
  divisions: [],
};
const named = (...people: string[]) => ({ ...empty, people });
let db: DatabaseService, service: CommunicationService, fixture: CreatedPostgresTestDatabase;
const approval = async (criteria: RecipientCriteria, conversationId?: string) => ({
  criteria,
  confirmedAll: criteria.all,
  fingerprint: (await service.preview(owner, { criteria, conversationId })).fingerprint,
});
async function thread(criteria: RecipientCriteria) {
  const id = randomUUID();
  await service.draft(owner, id);
  const first = {
    kind: "FIRST",
    subject: "Program",
    body: "Primul mesaj",
    media: [],
    operationId: randomUUID(),
    recipients: await approval(criteria),
  };
  await service.publish(owner, id, first);
  return { id, first };
}
describe.skipIf(!source)("Release B · PostgreSQL privat", () => {
  beforeAll(async () => {
    if (!harness.target.allowed) throw Error("Laborator local obligatoriu");
    fixture = await harness.createDatabase("bh103_b_general");
    db = new DatabaseService(
      new ConfigService({
        DATA_STORE: "postgres",
        DATABASE_URL: fixture.connectionString,
        API_SCHEMA_POLICY: "apply",
      }),
    );
    await db.onModuleInit();
    expect(
      (await db.query("SELECT current_setting('bh103.disposable_cluster') v")).rows[0]?.v,
    ).toBe("on");
    await db.query(
      `INSERT INTO users(id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
      SELECT id,'Sintetic '||n,'synthetic-'||n,'fixture',true,jsonb_build_array((ARRAY['STAFF','LOCATION_MANAGER','EXECUTIVE_MANAGER','DIVISION_MANAGER','DEPARTMENT_MANAGER'])[((n-1)%5)+1]),'[]',now(),now()
      FROM unnest($1::uuid[]) WITH ORDINALITY f(id,n)`,
      [ids],
    );
    service = new CommunicationService(db);
  }, 60000);
  afterAll(async () => {
    if (fixture) await harness.closeAndDrop(fixture, [db]);
  });
  it("fingerprints the catalog and confirms schema startup", async () => {
    expect((await db.schemaState()).version).toBe(23);
    await expect(
      db.transaction(async (tx) => {
        await tx.query("DROP INDEX public.communication_media_archive_idx");
        await verifySchemaMigrationV23(
          {
            query: tx.query.bind(tx),
            exec: async (q) => {
              await tx.query(q);
            },
          },
          true,
        );
      }),
    ).rejects.toThrow("Communication schema fingerprint invalid");
    expect((await db.schemaState()).version).toBe(23);
  });
  it.each([20, 100, 500])(
    "resolves, publishes and paginates %i recipients in sets",
    async (size) => {
      const criteria = named(...ids.slice(1, size + 1));
      const preview = await service.preview(owner, { criteria });
      expect(preview.total).toBe(size);
      expect(preview.people.length).toBe(Math.min(30, size));
      const { id, first } = await thread(criteria);
      expect((await service.detail(peer, id)).participants).toBe(size + 1);
      expect((await service.publish(owner, id, first)).seq).toBe(1);
    },
  );
  it("protects drafts, snapshots recipients and requires the active creator to add people", async () => {
    const id = randomUUID();
    await service.draft(owner, id);
    await expect(service.receipt(executive, id, randomUUID())).rejects.toThrow();
    const criteria = named(peer, peer, executive);
    const input = {
      kind: "FIRST",
      operationId: randomUUID(),
      body: "Text",
      media: [],
      subject: "Subiect",
      recipients: await approval(criteria),
    };
    expect(() => service.publish(owner, id, { ...input, subject: " " })).toThrow();
    await db.query("UPDATE users SET active=false WHERE id=$1", [executive]);
    await expect(service.publish(owner, id, input)).rejects.toThrow("s-a schimbat");
    await db.query("UPDATE users SET active=true WHERE id=$1", [executive]);
    await Promise.all([service.publish(owner, id, input), service.publish(owner, id, input)]);
    await expect(service.detail(outsider, id)).rejects.toThrow();
    const add = {
      kind: "ADDED",
      operationId: randomUUID(),
      confirmedHistory: true,
      recipients: await approval(named(outsider), id),
    };
    await expect(service.publish(executive, id, add)).rejects.toThrow();
    await Promise.all([service.publish(owner, id, add), service.publish(owner, id, add)]);
    expect((await service.detail(outsider, id)).unread).toBe(1);
    expect((await service.history(outsider, id, 2147483647, 0)).map((m) => m.kind)).toEqual([
      "FIRST",
      "ADDED",
    ]);
    expect(await service.members(peer, id, 0)).toHaveLength(4);
  });
  it("freezes bulk read across visible, muted and archived conversations and retries only for the active participant", async () => {
    const reader = ids[483]!, other = ids[484]!, stranger = ids[485]!;
    const { id: visible } = await thread(named(reader, other));
    const { id: muted } = await thread(named(reader));
    const { id: archived } = await thread(named(reader));
    await service.preferences(reader, muted, { muted: true });
    await service.preferences(reader, archived, { archived: true });
    const threads = await service.readSelection(reader);
    expect(threads).toEqual(expect.arrayContaining([visible, muted, archived].map(id => ({ id, through: 1 }))));
    const selected = { threads };
    const reply = { kind: "REPLY", operationId: randomUUID(), media: [], body: "După selectare" };
    await Promise.all([service.markSelectedRead(reader, selected), service.publish(owner, visible, reply)]);
    const later = await thread(named(reader));
    await service.markSelectedRead(reader, selected);
    expect(await service.detail(reader, visible)).toMatchObject({ unread: 1, lastRead: 1 });
    expect(await service.detail(reader, muted)).toMatchObject({ muted: true, unread: 0 });
    expect(await service.detail(reader, archived)).toMatchObject({ archived: true, unread: 0 });
    expect(await service.detail(reader, later.id)).toMatchObject({ unread: 1, lastRead: 0 });
    expect(await service.detail(other, visible)).toMatchObject({ unread: 2, lastRead: 0 });
    expect(await service.participantReadPage(owner, archived, 0)).toMatchObject({ upToDate: 1 });
    await service.markSelectedRead(owner, { threads: [{ id: archived, through: 1 }] });
    expect((await service.detail(owner, archived)).lastRead).toBe(0);
    await service.markSelectedRead(stranger, { threads: [{ id: visible, through: 2 }] });
    await service.markSelectedRead(reader, { threads: [{ id: visible, through: 100 }] });
    expect((await service.detail(reader, visible)).lastRead).toBe(1);
    expect(() => service.markSelectedRead(reader, { ...selected, userId: other })).toThrow();
    await db.query("UPDATE users SET active=false WHERE id=$1", [reader]);
    try {
      await expect(service.readSelection(reader)).rejects.toMatchObject({ status: 403 });
      await expect(service.markSelectedRead(reader, selected)).rejects.toMatchObject({ status: 403 });
    } finally {
      await db.query("UPDATE users SET active=true WHERE id=$1", [reader]);
    }
  });
  it("restricts nominal unread status to the creator and counts recipients across pages", async () => {
    const recipients = ids.slice(1, 34);
    const { id } = await thread(named(...recipients));
    const late = ids[40]!;
    await expect(service.participantReadPage(late, id, 0)).rejects.toMatchObject({ status: 404 });
    await expect(service.participantReadPage(executive, id, 0)).rejects.toMatchObject({
      status: 403,
    });
    for (const person of await service.members(executive, id, 0)) {
      expect(Object.keys(person).sort()).toEqual(["id", "name"]);
    }
    const readPage = (offset = 0) => service.participantReadPage(owner, id, offset);
    expect(await readPage()).toMatchObject({ upToDate: 0, recipients: 33 });
    await service.preferences(peer, id, { readThrough: 1, muted: true, archived: true });
    await service.publish(peer, id, {
      kind: "REPLY",
      operationId: randomUUID(),
      body: "Răspuns",
      media: [],
    });
    const [first, second, emptyPage] = await Promise.all([readPage(), readPage(30), readPage(60)]);
    for (const page of [first, second, emptyPage])
      expect(page).toMatchObject({ upToDate: 1, recipients: 33 });
    expect(first.people).toHaveLength(30);
    expect(second.people).toHaveLength(4);
    expect(emptyPage.people).toEqual([]);
    const all = [...first.people, ...second.people];
    expect(all.find((p) => p.id === peer)?.hasUnread).toBe(false);
    expect(all.find((p) => p.id === owner)?.hasUnread).toBe(true);
    await service.publish(owner, id, {
      kind: "ADDED",
      operationId: randomUUID(),
      confirmedHistory: true,
      recipients: await approval(named(late), id),
    });
    const beforeRead = await service.detail(late, id);
    expect(beforeRead).toMatchObject({ lastRead: 2, unread: 1 });
    const statuses = async () => [...(await readPage()).people, ...(await readPage(30)).people];
    expect((await statuses()).find((p) => p.id === late)?.hasUnread).toBe(true);
    expect((await statuses()).find((p) => p.id === peer)?.hasUnread).toBe(true);
    await service.preferences(late, id, { readThrough: 3 });
    expect((await statuses()).find((p) => p.id === late)?.hasUnread).toBe(false);
    expect(await readPage()).toMatchObject({ upToDate: 1, recipients: 34 });
    await db.query("UPDATE users SET active=false WHERE id=$1", [owner]);
    try {
      await expect(readPage()).rejects.toMatchObject({ status: 403 });
    } finally {
      await db.query("UPDATE users SET active=true WHERE id=$1", [owner]);
    }
  });
  it("revalidates subscriptions, counts other authors, preserves preferences and read cursors", async () => {
    await db.query(
      `INSERT INTO push_subscriptions(endpoint,user_id,payload,created_at,updated_at) VALUES('https://push.invalid/b',$1,'{}',now(),now())`,
      [peer],
    );
    const { id } = await thread(named(peer));
    const reply = () =>
      service.publish(owner, id, {
        kind: "REPLY",
        operationId: randomUUID(),
        body: "Text",
        media: [],
      });
    await Promise.all([reply(), reply()]);
    const own = await service.publish(peer, id, {
      kind: "REPLY",
      operationId: randomUUID(),
      body: "Răspuns",
      media: [],
    });
    expect(own.seq).toBe(4);
    expect((await service.detail(peer, id)).unread).toBe(3);
    const count = async () => (await db.query(unreadThreadsSql, [peer])).rows[0]!.count as number;
    const before = await count();
    await service.preferences(peer, id, { archived: true, muted: true, readThrough: 1 });
    expect(await count()).toBe(before - 1);
    expect((await service.detail(peer, id)).unread).toBe(2);
    await db.query("UPDATE users SET active=false WHERE id=$1", [peer]);
    await expect(service.history(peer, id, 2147483647, 0)).rejects.toThrow();
    await db.query("UPDATE users SET active=true WHERE id=$1", [peer]);
    expect(await service.detail(peer, id)).toMatchObject({
      muted: true,
      archived: true,
      unread: 2,
    });
    await service.preferences(peer, id, { readThrough: 0, archived: false, muted: false });
    expect((await service.detail(peer, id)).unread).toBe(2);
    const events = await db.query(
      "SELECT count(*)::int n FROM outbox_events WHERE aggregate_id=$1 AND event_type='push.communication.message'",
      [id],
    );
    expect(events.rows[0]!.n).toBeGreaterThanOrEqual(1);
    expect((await service.history(peer, id, 2147483647, 2)).map((m) => m.seq)).toEqual([3, 4]);
    await expect(service.preferences(peer, id, { readThrough: 5 })).rejects.toThrow();
  });
  it("applies the v22 to v23 LEGACY transaction and preserves historical rows and ledger", async () => {
    const old = await harness.createDatabase("bh103_b_legacy");
    const config = new ConfigService({
      DATA_STORE: "postgres",
      DATABASE_URL: old.connectionString,
      API_SCHEMA_POLICY: "apply",
    });
    const legacy = new DatabaseService(config);
    const client = new Client({ connectionString: old.connectionString });
    try {
      vi.spyOn(
        legacy as unknown as { runSchemaMigrationV23(): Promise<void> },
        "runSchemaMigrationV23",
      ).mockResolvedValue(undefined);
      await legacy.onModuleInit();
      await client.connect();
      expect((await legacy.schemaState()).version).toBe(22);
      await client.query(
        "INSERT INTO locations(id,code,name) VALUES($1,'B23','Istoric sintetic')",
        [randomUUID()],
      );
      await client.query(
        "INSERT INTO audit_events(id,actor_id,action,resource_id,resource_type,occurred_at) VALUES($1,$2,'fixture',$3,'fixture',now())",
        [randomUUID(), randomUUID(), randomUUID()],
      );
      const snapshot = async () => {
        const rows = [];
        for (const sql of [
          "SELECT * FROM locations ORDER BY id",
          "SELECT * FROM audit_events ORDER BY id",
          "SELECT * FROM schema_migrations WHERE version<=22 ORDER BY version",
        ])
          rows.push((await client.query(sql)).rows);
        return rows;
      };
      const before = await snapshot();
      await migrateLegacyDevTestSchema(
        {
          query: (sql, args) => client.query(sql, args ? [...args] : undefined),
          exec: async (sql) => {
            await client.query(sql);
          },
        },
        23,
        old.databaseName,
      );
      expect(await snapshot()).toEqual(before);
      expect((await legacy.schemaState()).version).toBe(23);
    } finally {
      await client.end();
      await harness.closeAndDrop(old, [legacy]);
    }
  }, 30000);
  it("combines criteria on one active membership and unions real roles with named recipients", async () => {
    const a = randomUUID(),
      b = randomUUID(),
      east = randomUUID(),
      west = randomUUID(),
      staff = ids[5]!,
      included = ids[10]!;
    for (const id of [a, b])
      await db.query("INSERT INTO locations(id,code,name) VALUES($1,$2,'Loc sintetic')", [
        id,
        "L" + id.replaceAll("-", "").toUpperCase(),
      ]);
    for (const id of [east, west])
      await db.query("INSERT INTO divisions(id,code,name) VALUES($1,$2,'Div sintetic')", [
        id,
        "D" + id.replaceAll("-", "").toUpperCase(),
      ]);
    for (const [location, division] of [
      [a, east],
      [a, west],
      [b, west],
    ])
      await db.query(
        "INSERT INTO location_divisions(id,location_id,division_id) VALUES($1,$2,$3)",
        [randomUUID(), location, division],
      );
    for (const [user, location, division] of [
      [staff, a, east],
      [staff, b, west],
      [included, a, west],
    ])
      await db.query(
        "INSERT INTO user_location_divisions(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)",
        [randomUUID(), user, location, division],
      );
    const criteria: RecipientCriteria = {
      ...empty,
      roles: ["STAFF"],
      locations: [a],
      divisions: [west],
      people: [executive, included],
    };
    const match = await service.preview(owner, { criteria });
    expect(match.people.map((p) => p.id).sort()).toEqual([executive, included].sort());
    await db.query(
      "UPDATE location_divisions SET active=false WHERE location_id=$1 AND division_id=$2",
      [a, west],
    );
    expect((await service.preview(owner, { criteria: { ...criteria, people: [] } })).total).toBe(0);
    const specialist = ids[32]!;
    await db.query("UPDATE users SET roles=roles || jsonb_build_array($2::text) WHERE id=$1", [
      specialist,
      "TECHNICAL",
    ]);
    expect(
      (await service.preview(owner, { criteria: { ...empty, roles: ["TECHNICAL"] } })).people.map(
        (p) => p.id,
      ),
    ).toEqual([specialist]);
    for (const role of [
      "EXECUTIVE_MANAGER",
      "LOCATION_MANAGER",
      "DIVISION_MANAGER",
      "DEPARTMENT_MANAGER",
      "STAFF",
    ])
      expect(
        (await service.preview(owner, { criteria: { ...empty, roles: [role] } })).total,
      ).toBeGreaterThan(90);
  });
  it("pages chronological history in both directions while a concurrent reply stays unread", async () => {
    const { id } = await thread(named(executive));
    const reply = (i: number) =>
      service.publish(owner, id, {
        kind: "REPLY",
        operationId: randomUUID(),
        body: String(i),
        media: [],
      });
    for (let i = 2; i <= 65; i++) await reply(i);
    const page = await service.history(executive, id, 2147483647, 0);
    const older = await service.history(executive, id, page[0]!.seq, 0);
    const earliest = await service.history(executive, id, older[0]!.seq, 0);
    expect([...earliest, ...older, ...page].map((m) => m.seq)).toEqual(
      Array.from({ length: 65 }, (_, i) => i + 1),
    );
    await Promise.all([reply(66), service.preferences(executive, id, { readThrough: 65 })]);
    expect((await service.detail(executive, id)).unread).toBe(1);
    expect((await service.history(executive, id, 2147483647, 65)).map((m) => m.seq)).toEqual([66]);
  });
  it("signals incoming activity only to eligible participants, independently of read progress and archive", async () => {
    const receiver = ids[500]!,
      stranger = ids[501]!;
    const latest = async (user: string) =>
      (
        await db.query<{ s: { id: string; key: string; conversationId: string } | null }>(
          "SELECT (" + latestSignalSql + ") AS s",
          [user],
        )
      ).rows[0]!.s;
    const { id } = await thread(named(receiver));
    const first = await latest(receiver);
    expect(first?.conversationId).toBe(id);
    expect(first?.key).toBe(first?.id);
    expect((await latest(owner))?.conversationId).not.toBe(id);
    expect((await latest(stranger))?.conversationId).not.toBe(id);
    await service.preferences(receiver, id, { readThrough: 1, archived: true });
    expect(first).toMatchObject({ alreadyRead: false });
    expect(await latest(receiver)).toEqual({ ...first, alreadyRead: true });
    expect((await service.history(receiver, id, 2147483647, 0))[0]?.authorId).toBe(owner);
    await service.preferences(receiver, id, { muted: true });
    const post = () =>
      service.publish(owner, id, {
        kind: "REPLY",
        body: "Nou",
        media: [],
        operationId: randomUUID(),
      });
    await post();
    expect((await latest(receiver))?.conversationId).not.toBe(id);
    expect((await service.detail(receiver, id)).unread).toBe(1);
    await service.preferences(receiver, id, { muted: false });
    expect((await latest(receiver))?.conversationId).not.toBe(id);
    await post();
    expect((await latest(receiver))?.conversationId).toBe(id);
  });
  it("suspends grouped Push, sends an archived signal, then rechecks Mute before a provider retry", async () => {
    const recipient = ids[12]!;
    await db.query(
      "INSERT INTO push_subscriptions(endpoint,user_id,payload,created_at,updated_at) VALUES('https://push.invalid/archive',$1,'{}',now(),now())",
      [recipient],
    );
    const repo = new PushDeliveryRepository(db),
      auth = new AuthorizationService(),
      calls: PushPayload[] = [];
    let unavailable = false;
    const worker = new PushDeliveryService(
      auth,
      new PushDeliveryConfig(new ConfigService({ WEB_PUSH_DELIVERY_ENABLED: "true" })),
      new PushRecipientResolver(auth, repo),
      repo,
      {
        assertConfigured() {},
        async send(_sub, payload) {
          calls.push(payload);
          if (unavailable) throw Object.assign(new Error("synthetic"), { statusCode: 503 });
          return { statusCode: 201 };
        },
      },
      () => 0,
    );
    const due = async (id: string) =>
      db.query(
        "UPDATE push_deliveries d SET available_at=now()-interval '1 second' FROM outbox_events e WHERE e.id=d.outbox_event_id AND e.aggregate_id=$1 AND d.status='PENDING'",
        [id],
      );
    const states = async (id: string) =>
      (
        await db.query(
          "SELECT d.status,d.attempt_count FROM push_deliveries d JOIN outbox_events e ON e.id=d.outbox_event_id WHERE e.aggregate_id=$1 ORDER BY d.created_at",
          [id],
        )
      ).rows;
    const { id } = await thread(named(recipient));
    await service.preferences(recipient, id, { archived: true });
    await service.publish(owner, id, {
      kind: "REPLY",
      operationId: randomUUID(),
      body: "Confidențial",
      media: [],
    });
    const signal = (
      await db.query<{ s: { key: string } }>("SELECT (" + latestSignalSql + ") s", [recipient])
    ).rows[0]!.s;
    expect(
      (
        await db.query("SELECT id FROM outbox_events WHERE id=$1 AND aggregate_id=$2", [
          signal.key,
          id,
        ])
      ).rowCount,
    ).toBe(1);
    await due(id);
    vi.stubEnv("COMMUNICATIONS_READ_ONLY", "true");
    try {
      await worker.runOnce();
      expect((await states(id)).every((d) => d.status === "PENDING" && d.attempt_count === 0)).toBe(
        true,
      );
    } finally {
      vi.unstubAllEnvs();
    }
    await worker.runOnce();
    const sent = calls.filter((p) => "conversationId" in p && p.conversationId === id);
    expect(sent.length).toBe((await states(id)).length);
    expect(sent.length).toBeGreaterThan(0);
    expect(Object.keys(sent[0]!).sort()).toEqual(["conversationId", "eventId", "type", "url", "v"]);
    expect(sent[0]!.url).toBe("/communications/" + id);
    expect((await states(id))[0]!.status).toBe("SENT");
    const second = (await thread(named(recipient))).id;
    unavailable = true;
    await due(second);
    await worker.runOnce();
    expect(await states(second)).toMatchObject([{ status: "PENDING", attempt_count: 1 }]);
    await service.preferences(recipient, second, { muted: true });
    await due(second);
    await worker.runOnce();
    expect(await states(second)).toMatchObject([{ status: "CANCELLED", attempt_count: 2 }]);
    expect(calls.filter((p) => "conversationId" in p && p.conversationId === second)).toHaveLength(
      1,
    );
  }, 30000);
  it("keeps published media during concurrent cleanup and rejects expiry atomically", async () => {
    const target = (await thread(named(executive))).id;
    const valid = randomUUID(),
      expired = randomUUID(),
      hash = "a".repeat(64);
    for (const [id, duration] of [
      [valid, "1 hour"],
      [expired, "-1 hour"],
    ])
      await db.query(
        `INSERT INTO communication_media(id,conversation_id,owner_id,kind,filename,declared_bytes,status,bytes,mime,sha256,expires_at,last_put_at)
        VALUES($1,$2,$3,'PDF','document.pdf',1,'READY',1,'application/pdf',$4,now()+$5::interval,now()-interval '1 hour')`,
        [id, target, owner, hash, duration],
      );
    const removed: string[] = [],
      raw: string[] = [];
    const storage = {
      async deleteKnownStagingObject(key: string) {
        raw.push(key);
      },
      async deleteGeneralDraftObjects(key: string) {
        removed.push(key);
      },
    };
    const media = new CommunicationMediaService(db, {
      enabled: true,
      storage,
    } as unknown as AttachmentRuntime);
    const send = (id: string) =>
      service.publish(owner, target, {
        kind: "REPLY",
        operationId: randomUUID(),
        body: "",
        media: [id],
      });
    const [published, rejected] = await Promise.allSettled([
      send(valid),
      send(expired),
      media.cleanup(),
    ]);
    expect(published.status).toBe("fulfilled");
    expect(rejected.status).toBe("rejected");
    await media.cleanup();
    expect(removed).toEqual([expired]);
    expect(raw.some((key) => key.includes(valid))).toBe(true);
    expect(await service.history(owner, target, 2147483647, 0)).toHaveLength(2);
    expect((await media.archive(executive, target, "PDF", 0)).map((f) => f.id)).toEqual([valid]);
    const other = (await thread(named(executive))).id;
    await expect(media.download(owner, other, valid, false)).rejects.toMatchObject({ status: 404 });
    const old = randomUUID();
    await service.draft(owner, old);
    await db.query("UPDATE communications SET created_at=now()-interval '2 days' WHERE id=$1", [
      old,
    ]);
    expect(await media.cleanup()).toBe(true);
    expect((await db.query("SELECT FROM communications WHERE id=$1", [old])).rows).toHaveLength(0);
  });
  it("upgrades a populated CLEAN v22 with its original receipt and standalone ledger", async () => {
    const old = await harness.createDatabase("bh103_b_clean");
    const db = new DatabaseService(
      new ConfigService({
        DATA_STORE: "postgres",
        DATABASE_URL: old.connectionString,
        API_SCHEMA_POLICY: "apply",
        DEMO_USERS_ENABLED: "false",
      }),
    );
    const client = new Client({ connectionString: old.connectionString });
    try {
      await client.connect();
      const sql: SchemaExecutor = {
        query: (q, params) => client.query(q, params ? [...params] : undefined),
        exec: async (q) => {
          await client.query(q);
        },
      };
      await client.query("BEGIN");
      await createCleanBaseline(sql, "postgres");
      await applyV17(sql, "postgres", "CLEAN_BASELINE");
      for (const migration of [
        applySchemaMigrationV18,
        applySchemaMigrationV19,
        applySchemaMigrationV20,
        applySchemaMigrationV21,
        applySchemaMigrationV22,
      ])
        await migration(sql, true);
      await client.query("COMMIT");
      expect(await classifySchema(sql, "postgres")).toMatchObject({
        origin: "CLEAN_BASELINE",
        version: 22,
      });
      await client.query(
        "INSERT INTO locations(id,code,name) VALUES($1,'CLEANB23','Istoric CLEAN sintetic')",
        [randomUUID()],
      );
      const before = (await client.query("SELECT * FROM schema_initialization")).rows;
      const markers = (
        await client.query("SELECT * FROM schema_migrations WHERE version<=22 ORDER BY version")
      ).rows;
      await db.onModuleInit();
      expect(await db.schemaState()).toMatchObject({ origin: "CLEAN_BASELINE", version: 23 });
      expect((await db.query("SELECT * FROM schema_initialization")).rows).toEqual(before);
      expect(
        (await db.query("SELECT * FROM schema_migrations WHERE version<=22 ORDER BY version")).rows,
      ).toEqual(markers);
      expect(
        (await db.query("SELECT name FROM locations WHERE code='CLEANB23'")).rows[0]!.name,
      ).toBe("Istoric CLEAN sintetic");
    } finally {
      await client.end();
      await harness.closeAndDrop(old, [db]);
    }
  }, 30000);
});
