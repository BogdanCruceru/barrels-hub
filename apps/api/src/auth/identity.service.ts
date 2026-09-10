import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import {
  pinSchema,
  usernameSchema,
  type AdminCreateUserInput,
  type AdminUpdateUserInput,
  type AdminUserDto,
  type AuthPrincipal,
  type DirectoryUserDto,
  type RoleCode,
} from "@barrels/contracts";
import { ConflictException, Injectable, OnModuleInit, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { QueryResultRow } from "pg";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { initializationFailure } from "../database/database-initialization";

interface UserRecord {
  active: boolean;
  createdAt: string;
  displayName: string;
  email?: string;
  employeeCode?: string;
  failedLoginAttempts: number;
  id: string;
  locationIds: string[];
  lockedUntil?: string;
  roles: RoleCode[];
  secretHash: string;
  updatedAt: string;
}

interface UserRow extends QueryResultRow {
  active: boolean;
  created_at: Date | string;
  display_name: string;
  email: string | null;
  employee_code: string | null;
  failed_login_attempts: number;
  id: string;
  location_ids: string[];
  locked_until: Date | string | null;
  roles: RoleCode[];
  secret_hash: string;
  updated_at: Date | string;
}

export interface UserMutationContext {
  readonly transaction?: DatabaseTransaction;
  readonly memoryUsers?: UserRecord[];
}

function hashSecret(secret: string, salt = randomBytes(16).toString("hex")): string {
  const digest = scryptSync(secret, salt, 64).toString("hex");
  return `${salt}:${digest}`;
}

function verifySecret(secret: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(":");
  if (!salt || !expectedHex) return false;
  const actual = scryptSync(secret, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

const dummySecretHash = hashSecret(randomBytes(32).toString("hex"));

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function normalizeOptional(value: string | null | undefined): string | undefined {
  const normalized = value?.trim().toLowerCase();
  return normalized || undefined;
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "23505");
}

export const INVALID_DEMO_USERS_CONFIGURATION = "invalid_demo_users_configuration";

export class InvalidDemoUsersConfigurationError extends Error {
  readonly code = INVALID_DEMO_USERS_CONFIGURATION;

  constructor() {
    super(INVALID_DEMO_USERS_CONFIGURATION);
    this.name = "InvalidDemoUsersConfigurationError";
  }
}

export function demoUsersEnabled(config: ConfigService): boolean {
  const configured = config.get<unknown>("DEMO_USERS_ENABLED");
  if (configured === undefined) return false;
  if (configured === "false") return false;
  if (configured !== "true") throw new InvalidDemoUsersConfigurationError();

  const environment = config.get<unknown>("NODE_ENV");
  if (environment !== "development" && environment !== "test") {
    throw new InvalidDemoUsersConfigurationError();
  }
  return true;
}

@Injectable()
export class IdentityService implements OnModuleInit {
  private readonly users: UserRecord[];
  private userMutationTail: Promise<void> = Promise.resolve();

  constructor(
    config: ConfigService,
    @Optional() private readonly database?: DatabaseService,
  ) {
    this.users = demoUsersEnabled(config) ? this.seedUsers() : [];
  }

  async onModuleInit(): Promise<void> {
    if (!this.database?.enabled) return;
    if (this.users.length && (await this.database.schemaState()).origin === "CLEAN_BASELINE") {
      initializationFailure("clean_origin_demo_seeding_forbidden");
    }
    for (const user of this.users) {
      await this.database.query(
        `INSERT INTO users
           (id, display_name, email, employee_code, secret_hash, active, roles, location_ids,
            created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10)
         ON CONFLICT (id) DO NOTHING`,
        [
          user.id,
          user.displayName,
          user.email ?? null,
          user.employeeCode ?? null,
          user.secretHash,
          user.active,
          JSON.stringify(user.roles),
          JSON.stringify(user.locationIds),
          user.createdAt,
          user.updatedAt,
        ],
      );
    }
  }

  async authenticate(username: string, pin: string): Promise<AuthPrincipal | null> {
    const parsedUsername = usernameSchema.safeParse(username);
    const parsedPin = pinSchema.safeParse(pin);
    if (!parsedUsername.success || !parsedPin.success) {
      verifySecret(pin, dummySecretHash);
      return null;
    }
    const user = this.database?.enabled
      ? await this.findDatabaseUserByUsername(parsedUsername.data)
      : this.users.find((candidate) => candidate.employeeCode === parsedUsername.data);

    if (!user) {
      verifySecret(pin, dummySecretHash);
      return null;
    }

    const now = new Date();
    if (user.lockedUntil && new Date(user.lockedUntil).getTime() > now.getTime()) return null;

    const secretMatches = verifySecret(pin, user.secretHash);
    if (!user.active) return null;
    if (!secretMatches) {
      await this.recordFailedLogin(user, now);
      return null;
    }

    await this.clearLoginLock(user.id);

    return {
      displayName: user.displayName,
      locationIds: [...user.locationIds],
      roles: [...user.roles],
      userId: user.id,
    };
  }

  async findDirectoryUser(userId: string): Promise<DirectoryUserDto | undefined> {
    const user = await this.findActiveUser(userId);
    return user ? this.toDirectoryUser(user) : undefined;
  }

  async isAssignableToLocation(userId: string, locationId: string): Promise<boolean> {
    const user = await this.findActiveUser(userId);
    return Boolean(
      user?.locationIds.includes(locationId) && !user.roles.includes("EXTERNAL_PARTNER"),
    );
  }

  async listAssignableUsers(locationId: string): Promise<DirectoryUserDto[]> {
    const users = this.database?.enabled ? await this.listDatabaseUsers() : this.users;
    return users
      .filter(
        (user) =>
          user.active &&
          user.locationIds.includes(locationId) &&
          !user.roles.includes("EXTERNAL_PARTNER"),
      )
      .map((user) => this.toDirectoryUser(user))
      .sort((left, right) => left.displayName.localeCompare(right.displayName, "ro"));
  }

  async listAdminUsers(): Promise<AdminUserDto[]> {
    const users = this.database?.enabled ? await this.listDatabaseUsers() : this.users;
    return users
      .map((user) => this.toAdminUser(user))
      .sort((left, right) => left.displayName.localeCompare(right.displayName, "ro"));
  }

  async withUserMutation<T>(
    userIds: string[],
    work: (context: UserMutationContext) => Promise<T>,
  ): Promise<T> {
    if (this.database?.enabled) {
      return this.database.transaction(async (transaction) => {
        // Lock caller and target in the same order, including cross-user admin updates.
        await transaction.query(
          "SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE",
          [[...new Set(userIds)].sort()],
        );
        return work({ transaction });
      });
    }

    const previous = this.userMutationTail;
    let release!: () => void;
    this.userMutationTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      // Publish only after audit succeeds. Reads never see an unaudited memory mutation.
      const originals = [...this.users];
      const memoryUsers = [...originals];
      const result = await work({ memoryUsers });
      for (let index = 0; index < memoryUsers.length; index++) {
        const saved = memoryUsers[index];
        const original = originals[index];
        // Authentication can update lock counters while audit is pending. A metadata-only
        // admin update must not discard those counters; an explicit secret reset still does.
        if (saved && original && saved !== original && saved.secretHash === original.secretHash) {
          saved.failedLoginAttempts = original.failedLoginAttempts;
          saved.lockedUntil = original.lockedUntil;
        }
      }
      this.users.splice(0, this.users.length, ...memoryUsers);
      return result;
    } finally {
      release();
    }
  }

  async findAdminUser(
    userId: string,
    context?: UserMutationContext,
  ): Promise<AdminUserDto | undefined> {
    const user = this.database?.enabled
      ? await this.findDatabaseUserById(userId, context?.transaction)
      : (context?.memoryUsers ?? this.users).find((candidate) => candidate.id === userId);
    return user ? this.toAdminUser(user) : undefined;
  }

  async createUser(
    input: AdminCreateUserInput,
    context?: UserMutationContext,
  ): Promise<AdminUserDto> {
    if (!this.database?.enabled && !context) {
      return this.withUserMutation([], (mutation) => this.createUser(input, mutation));
    }
    const now = new Date().toISOString();
    const user: UserRecord = {
      active: input.active,
      createdAt: now,
      displayName: input.displayName.trim(),
      email: normalizeOptional(input.email),
      employeeCode: normalizeOptional(input.employeeCode),
      failedLoginAttempts: 0,
      id: randomUUID(),
      locationIds: [...new Set(input.locationIds)],
      roles: [...new Set(input.roles)],
      secretHash: hashSecret(input.secret),
      updatedAt: now,
    };

    if (this.database?.enabled) {
      try {
        const result = await (context?.transaction ?? this.database).query<UserRow>(
          `INSERT INTO users
             (id, display_name, email, employee_code, secret_hash, active, roles, location_ids,
              created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10)
           RETURNING *`,
          [
            user.id,
            user.displayName,
            user.email ?? null,
            user.employeeCode ?? null,
            user.secretHash,
            user.active,
            JSON.stringify(user.roles),
            JSON.stringify(user.locationIds),
            user.createdAt,
            user.updatedAt,
          ],
        );
        const saved = result.rows[0];
        if (!saved) throw new Error("Utilizatorul nu a putut fi salvat.");
        return this.toAdminUser(this.fromRow(saved));
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictException("E-mailul sau numele de utilizator este deja folosit.");
        }
        throw error;
      }
    }

    const users = context?.memoryUsers ?? this.users;
    this.assertUniqueMemoryIdentifiers(user, undefined, users);
    users.push(user);
    return this.toAdminUser(user);
  }

  async updateUser(
    userId: string,
    input: AdminUpdateUserInput,
    context?: UserMutationContext,
  ): Promise<AdminUserDto | undefined> {
    if (!this.database?.enabled && !context) {
      return this.withUserMutation([userId], (mutation) =>
        this.updateUser(userId, input, mutation),
      );
    }
    const users = context?.memoryUsers ?? this.users;
    const current = this.database?.enabled
      ? await this.findDatabaseUserById(userId, context?.transaction)
      : users.find((candidate) => candidate.id === userId);
    if (!current) return undefined;

    const updated: UserRecord = {
      ...current,
      active: input.active,
      displayName: input.displayName.trim(),
      email: normalizeOptional(input.email),
      employeeCode: normalizeOptional(input.employeeCode),
      failedLoginAttempts: input.secret ? 0 : current.failedLoginAttempts,
      locationIds: [...new Set(input.locationIds)],
      lockedUntil: input.secret ? undefined : current.lockedUntil,
      roles: [...new Set(input.roles)],
      secretHash: input.secret ? hashSecret(input.secret) : current.secretHash,
      updatedAt: new Date().toISOString(),
    };

    if (this.database?.enabled) {
      try {
        const result = await (context?.transaction ?? this.database).query<UserRow>(
          `UPDATE users
           SET display_name = $2, email = $3, employee_code = $4, secret_hash = $5,
               active = $6, roles = $7::jsonb, location_ids = $8::jsonb, updated_at = $9,
               failed_login_attempts = $10, locked_until = $11
           WHERE id = $1
           RETURNING *`,
          [
            updated.id,
            updated.displayName,
            updated.email ?? null,
            updated.employeeCode ?? null,
            updated.secretHash,
            updated.active,
            JSON.stringify(updated.roles),
            JSON.stringify(updated.locationIds),
            updated.updatedAt,
            updated.failedLoginAttempts,
            updated.lockedUntil ?? null,
          ],
        );
        const saved = result.rows[0];
        return saved ? this.toAdminUser(this.fromRow(saved)) : undefined;
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictException("E-mailul sau numele de utilizator este deja folosit.");
        }
        throw error;
      }
    }

    this.assertUniqueMemoryIdentifiers(updated, userId, users);
    const index = users.findIndex((candidate) => candidate.id === userId);
    users[index] = updated;
    return this.toAdminUser(updated);
  }

  private async findActiveUser(userId: string): Promise<UserRecord | undefined> {
    const user = this.database?.enabled
      ? await this.findDatabaseUserById(userId)
      : this.users.find((candidate) => candidate.id === userId);
    return user?.active ? user : undefined;
  }

  private async findDatabaseUserByUsername(username: string): Promise<UserRecord | undefined> {
    const result = await this.database?.query<UserRow>(
      "SELECT * FROM users WHERE lower(employee_code) = $1 LIMIT 1",
      [username],
    );
    const row = result?.rows[0];
    return row ? this.fromRow(row) : undefined;
  }

  private async recordFailedLogin(user: UserRecord, now: Date): Promise<void> {
    const lockUntil = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
    if (this.database?.enabled) {
      await this.database.query(
        `UPDATE users
         SET failed_login_attempts =
               CASE
                 WHEN locked_until IS NOT NULL AND locked_until <= $2 THEN 1
                 ELSE failed_login_attempts + 1
               END,
             locked_until =
               CASE
                 WHEN (
                   CASE
                     WHEN locked_until IS NOT NULL AND locked_until <= $2 THEN 1
                     ELSE failed_login_attempts + 1
                   END
                 ) >= 5 THEN $3
                 WHEN locked_until IS NOT NULL AND locked_until <= $2 THEN NULL
                 ELSE locked_until
               END
         WHERE id = $1`,
        [user.id, now.toISOString(), lockUntil],
      );
      return;
    }

    const expired = Boolean(user.lockedUntil && new Date(user.lockedUntil).getTime() <= now.getTime());
    user.failedLoginAttempts = expired ? 1 : user.failedLoginAttempts + 1;
    user.lockedUntil = user.failedLoginAttempts >= 5 ? lockUntil : undefined;
  }

  private async clearLoginLock(userId: string): Promise<void> {
    if (this.database?.enabled) {
      await this.database.query(
        `UPDATE users
         SET failed_login_attempts = 0, locked_until = NULL
         WHERE id = $1 AND (failed_login_attempts <> 0 OR locked_until IS NOT NULL)`,
        [userId],
      );
      return;
    }

    const user = this.users.find((candidate) => candidate.id === userId);
    if (user) {
      user.failedLoginAttempts = 0;
      user.lockedUntil = undefined;
    }
  }

  private async findDatabaseUserById(
    userId: string,
    transaction?: DatabaseTransaction,
  ): Promise<UserRecord | undefined> {
    const result = await (transaction ?? this.database)?.query<UserRow>(
      "SELECT * FROM users WHERE id = $1",
      [userId],
    );
    const row = result?.rows[0];
    return row ? this.fromRow(row) : undefined;
  }

  private async listDatabaseUsers(): Promise<UserRecord[]> {
    const result = await this.database?.query<UserRow>("SELECT * FROM users ORDER BY display_name");
    return result?.rows.map((row) => this.fromRow(row)) ?? [];
  }

  private fromRow(row: UserRow): UserRecord {
    return {
      active: row.active,
      createdAt: iso(row.created_at),
      displayName: row.display_name,
      email: row.email ?? undefined,
      employeeCode: row.employee_code ?? undefined,
      failedLoginAttempts: row.failed_login_attempts,
      id: row.id,
      locationIds: [...row.location_ids],
      lockedUntil: row.locked_until ? iso(row.locked_until) : undefined,
      roles: [...row.roles],
      secretHash: row.secret_hash,
      updatedAt: iso(row.updated_at),
    };
  }

  private toDirectoryUser(user: UserRecord): DirectoryUserDto {
    return {
      displayName: user.displayName,
      id: user.id,
      locationIds: [...user.locationIds],
      roles: [...user.roles],
    };
  }

  private toAdminUser(user: UserRecord): AdminUserDto {
    return {
      active: user.active,
      createdAt: user.createdAt,
      displayName: user.displayName,
      email: user.email,
      employeeCode: user.employeeCode,
      id: user.id,
      locationIds: [...user.locationIds],
      roles: [...user.roles],
      updatedAt: user.updatedAt,
    };
  }

  private assertUniqueMemoryIdentifiers(
    user: UserRecord,
    ignoredId?: string,
    users = this.users,
  ): void {
    const duplicate = users.some(
      (candidate) =>
        candidate.id !== ignoredId &&
        ((user.email && candidate.email === user.email) ||
          (user.employeeCode && candidate.employeeCode === user.employeeCode)),
    );
    if (duplicate) {
      throw new ConflictException("E-mailul sau numele de utilizator este deja folosit.");
    }
  }

  private seedUsers(): UserRecord[] {
    const now = "2026-08-01T00:00:00.000Z";
    return [
      {
        active: true,
        createdAt: now,
        displayName: "Bogdan Cruceru",
        email: "bogdan@barrels.local",
        employeeCode: "executive.manager",
        failedLoginAttempts: 0,
        id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
        locationIds: [
          "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01",
          "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02",
          "80d56d4a-2165-4c0e-a0e9-d0bf50d69a03",
        ],
        roles: ["EXECUTIVE_MANAGER"],
        secretHash: hashSecret("1357"),
        updatedAt: now,
      },
      {
        active: true,
        createdAt: now,
        displayName: "Staff Barrels Pub",
        employeeCode: "staff.pub",
        failedLoginAttempts: 0,
        id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
        locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
        roles: ["STAFF"],
        secretHash: hashSecret("2468"),
        updatedAt: now,
      },
      {
        active: true,
        createdAt: now,
        displayName: "Manager Barrels Pub",
        email: "manager.pub@barrels.local",
        employeeCode: "manager.pub",
        failedLoginAttempts: 0,
        id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103",
        locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
        roles: ["LOCATION_MANAGER"],
        secretHash: hashSecret("2580"),
        updatedAt: now,
      },
      {
        active: true,
        createdAt: now,
        displayName: "Manager Restaurant Nava",
        email: "manager.nava@barrels.local",
        employeeCode: "manager.nava",
        failedLoginAttempts: 0,
        id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4104",
        locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a02"],
        roles: ["LOCATION_MANAGER"],
        secretHash: hashSecret("3690"),
        updatedAt: now,
      },
      {
        active: true,
        createdAt: now,
        displayName: "Division Manager Pilot",
        email: "division@barrels.local",
        employeeCode: "division.manager",
        failedLoginAttempts: 0,
        id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4105",
        locationIds: [
          "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01",
          "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02",
          "80d56d4a-2165-4c0e-a0e9-d0bf50d69a03",
        ],
        roles: ["DIVISION_MANAGER"],
        secretHash: hashSecret("1470"),
        updatedAt: now,
      },
      {
        active: true,
        createdAt: now,
        displayName: "Tehnic Barrels Pub",
        email: "tehnic.pub@barrels.local",
        employeeCode: "tehnic.pub",
        failedLoginAttempts: 0,
        id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106",
        locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
        roles: ["TECHNICAL"],
        secretHash: hashSecret("3579"),
        updatedAt: now,
      },
    ];
  }
}
