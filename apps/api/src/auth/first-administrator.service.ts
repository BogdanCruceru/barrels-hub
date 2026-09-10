import { adminCreateUserSchema, type AdminCreateUserInput } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { AuditService } from "../audit/audit.service";
import type { CleanTargetBinding } from "../database/clean-target";
import { APPLICATION_TABLES } from "../database/database-initialization";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import {
  assertBootstrapDemoDisabled,
  BootstrapError,
  bootstrapFailure,
} from "../database/first-administrator-guard";
import { IdentityService } from "./identity.service";

// Reserved technical actor, NOT an authenticated principal and NOT a synthetic users row.
export const FIRST_ADMINISTRATOR_ACTOR = "00000000-0000-4000-8000-000000000003";
export const FIRST_ADMINISTRATOR_ACTION = "user.first_administrator_bootstrapped";
const accountSchema = adminCreateUserSchema
  .pick({ displayName: true, employeeCode: true, email: true, secret: true })
  .strict();
export const bootstrapDetailsSchema = accountSchema.omit({ secret: true });
export type BootstrapAccount = Pick<
  AdminCreateUserInput,
  "displayName" | "employeeCode" | "email" | "secret"
>;

/** Deliberately not registered as a Nest provider or invoked by application startup. */
export class FirstAdministratorService {
  private readonly identity: IdentityService;
  private readonly audit: AuditService;

  constructor(
    private readonly database: DatabaseService,
    config: ConfigService,
  ) {
    // IdentityService's constructor must never enter its demo-user path.
    assertBootstrapDemoDisabled(config.get<unknown>("DEMO_USERS_ENABLED"));
    this.identity = new IdentityService(config, database);
    this.audit = new AuditService(database);
  }

  private async phase(_phase: string): Promise<void> {}

  async bootstrap(
    binding: CleanTargetBinding,
    input: BootstrapAccount,
  ): Promise<{ userId: string }> {
    const parsed = accountSchema.safeParse(input);
    if (!parsed.success) throw new BootstrapError("first_admin_input_invalid");
    const account = parsed.data;
    try {
      return await this.database.firstAdministratorTransaction(binding, async (transaction) => {
        const user = await this.identity.createUser(
          {
            ...account,
            active: true,
            roles: ["EXECUTIVE_MANAGER"],
            locationIds: [],
          },
          { transaction },
        );
        account.secret = "";
        await this.phase("after-user");
        const event = await this.audit.record(
          {
            actorId: FIRST_ADMINISTRATOR_ACTOR,
            action: FIRST_ADMINISTRATOR_ACTION,
            resourceId: user.id,
            resourceType: "user",
            metadata: {
              subjectUserId: user.id,
              initializationId: binding.initializationId.toLowerCase(),
              executionMode: "operator_cli",
            },
          },
          transaction,
        );
        await this.phase("before-postconditions");
        await this.verifyPostconditions(transaction, user.id, event.id, binding, account);
        return { userId: user.id };
      });
    } catch (error) {
      throw bootstrapFailure(error);
    } finally {
      account.secret = "";
    }
  }

  private async verifyPostconditions(
    db: DatabaseTransaction,
    userId: string,
    auditId: string,
    binding: CleanTargetBinding,
    account: BootstrapAccount,
  ): Promise<void> {
    const fail = () => {
      throw new BootstrapError("first_admin_postcondition_failed");
    };
    for (const table of APPLICATION_TABLES.filter((table) => table !== "schema_migrations")) {
      const expected = table === "users" || table === "audit_events" ? 1 : 0;
      if (
        (await db.query(`SELECT count(*)::int AS count FROM public.${table}`)).rows[0]?.count !==
        expected
      )
        fail();
    }
    const user = (
      await db.query(
        `SELECT id,display_name,employee_code,email,active,roles,location_ids,
      failed_login_attempts,locked_until,created_at,updated_at,
      secret_hash ~ '^[0-9a-f]{32}:[0-9a-f]{128}$' AS hash_valid FROM public.users WHERE id=$1`,
        [userId],
      )
    ).rows[0];
    if (
      !user ||
      !user.active ||
      user.display_name !== account.displayName ||
      user.employee_code !== account.employeeCode ||
      user.email !== (account.email?.trim().toLowerCase() ?? null) ||
      !user.hash_valid ||
      user.failed_login_attempts !== 0 ||
      user.locked_until !== null ||
      JSON.stringify(user.roles) !== '["EXECUTIVE_MANAGER"]' ||
      JSON.stringify(user.location_ids) !== "[]" ||
      !user.created_at ||
      String(user.created_at) !== String(user.updated_at)
    )
      fail();
    const event = (await db.query("SELECT * FROM public.audit_events WHERE id=$1", [auditId]))
      .rows[0];
    if (
      !event ||
      event.actor_id !== FIRST_ADMINISTRATOR_ACTOR ||
      event.action !== FIRST_ADMINISTRATOR_ACTION ||
      event.resource_id !== userId ||
      event.resource_type !== "user" ||
      !event.occurred_at ||
      JSON.stringify(Object.keys(event.metadata).sort()) !==
        '["executionMode","initializationId","subjectUserId"]' ||
      event.metadata.subjectUserId !== userId ||
      event.metadata.initializationId !== binding.initializationId.toLowerCase() ||
      event.metadata.executionMode !== "operator_cli"
    )
      fail();
    for (const sequence of ["work_request_code_seq", "task_code_seq"]) {
      if ((await db.query(`SELECT is_called FROM public.${sequence}`)).rows[0]?.is_called !== false)
        fail();
    }
  }
}
