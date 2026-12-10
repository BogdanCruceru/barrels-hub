import { createHash } from "node:crypto";
import type {
  AdminAccessConfigurationInput,
  AdminUserAccessStateDto,
  AdminUserDto,
  AuthPrincipal,
} from "@barrels/contracts";
import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { AdminUserMembershipsRepository } from "../admin-user-memberships/admin-user-memberships.repository";
import { AdminUserMembershipsService } from "../admin-user-memberships/admin-user-memberships.service";
import { AdminUserManagementScopesRepository } from "../admin-user-management-scopes/admin-user-management-scopes.repository";
import { AdminUserManagementScopesService } from "../admin-user-management-scopes/admin-user-management-scopes.service";
import type { DatabaseTransaction } from "../database/database.service";

type Pair = { locationId: string; divisionId: string | null };
type Relationship = Pair & { id: string; active: boolean };
const key = (pair: Pair): string => `${pair.locationId}:${pair.divisionId ?? "*"}`;
const ordered = <T extends Pair>(pairs: T[]): T[] =>
  [...pairs].sort((a, b) => key(a).localeCompare(key(b)));

export function requireAccessTransaction(transaction?: DatabaseTransaction): DatabaseTransaction {
  if (!transaction)
    throw new ServiceUnavailableException({
      error: "access_configuration_storage_unsupported",
      message: "Configurarea atomică a accesului necesită stocare relațională tranzacțională.",
    });
  return transaction;
}

@Injectable()
export class AdminUserAccessService {
  constructor(
    private readonly memberships: AdminUserMembershipsService,
    private readonly membershipRepository: AdminUserMembershipsRepository,
    private readonly scopes: AdminUserManagementScopesService,
    private readonly scopeRepository: AdminUserManagementScopesRepository,
  ) {}

  // Caller holds the target user lock. Every provisioning/lifecycle writer takes
  // that lock first, so these reads form one coherent state even at READ COMMITTED.
  async snapshot(
    user: AdminUserDto,
    transaction: DatabaseTransaction,
  ): Promise<AdminUserAccessStateDto> {
    const credential = await transaction.query<{ secret_hash: string }>(
      "SELECT secret_hash FROM users WHERE id = $1",
      [user.id],
    );
    if (!credential.rows[0]) throw new NotFoundException("Utilizatorul nu a fost găsit.");
    const accessConfiguration = {
      memberships: await this.membershipRepository.listByUserId(user.id, transaction),
      managementScopes: await this.scopeRepository.listByUserId(user.id, transaction),
    };
    // Explicit allowlist: no canonical state or credential material is returned/logged.
    const canonical = {
      user: {
        id: user.id,
        active: user.active,
        displayName: user.displayName,
        employeeCode: user.employeeCode ?? null,
        email: user.email ?? null,
        roles: [...new Set(user.roles)].sort(),
        locationIds: [...new Set(user.locationIds)].sort(),
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
        secretHash: credential.rows[0].secret_hash,
      },
      memberships: ordered(accessConfiguration.memberships),
      managementScopes: ordered(accessConfiguration.managementScopes),
    };
    const accessStateToken = `v1:${createHash("sha256").update(JSON.stringify(canonical)).digest("hex")}`;
    return { ...user, accessConfiguration, accessStateToken };
  }

  async assertCurrentState(
    user: AdminUserDto,
    expectedToken: string,
    transaction: DatabaseTransaction,
  ): Promise<AdminUserAccessStateDto> {
    const current = await this.snapshot(user, transaction);
    if (current.accessStateToken !== expectedToken) {
      throw new ConflictException({
        error: "admin_user_state_stale",
        message: "Starea utilizatorului s-a schimbat. Reîncarcă datele înainte de salvare.",
      });
    }
    return current;
  }

  sameAccess(
    current: AdminUserAccessStateDto,
    saved: AdminUserDto,
    desired: AdminAccessConfigurationInput,
  ): boolean {
    const sameSet = (left: string[], right: string[]) =>
      left.length === right.length && left.every(value => right.includes(value));
    return current.active === saved.active && sameSet(current.roles, saved.roles) &&
      sameSet(current.locationIds, saved.locationIds) &&
      (["memberships", "managementScopes"] as const).every(collection =>
        sameSet(current.accessConfiguration[collection].filter(row => row.active).map(key), desired[collection].map(key)));
  }

  // Caller holds actor + target user locks and has rechecked current Executive authority.
  // No public transaction-opening relationship endpoint may be called here.
  async reconcile(
    user: AdminUserDto,
    desired: AdminAccessConfigurationInput,
    principal: AuthPrincipal,
    transaction: DatabaseTransaction,
  ): Promise<AdminUserDto> {
    const pairs = [...desired.memberships, ...desired.managementScopes];
    if (pairs.some((pair) => !user.locationIds.includes(pair.locationId))) {
      throw new ConflictException({
        error: "access_configuration_location_access_missing",
        message: "O relație solicitată nu este în accesul actual al utilizatorului.",
      });
    }

    // Lock the union before per-row validation so concurrent editors of different
    // users cannot acquire shared catalog parents in opposite location order.
    await transaction.query(
      "SELECT id FROM locations WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE",
      [[...new Set(pairs.map((pair) => pair.locationId))].sort()],
    );
    await transaction.query(
      "SELECT id FROM divisions WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE",
      [[...new Set(pairs.flatMap((pair) => (pair.divisionId ? [pair.divisionId] : [])))].sort()],
    );
    for (const pair of ordered(pairs)) {
      if (pair.divisionId !== null)
        await transaction.query(
          "SELECT id FROM location_divisions WHERE location_id = $1 AND division_id = $2 FOR UPDATE",
          [pair.locationId, pair.divisionId],
        );
    }

    await this.reconcileCollection(
      desired.memberships,
      await this.membershipRepository.listByUserId(user.id, transaction),
      (pair) => this.memberships.assertPreservedInTransaction(user.id, pair, transaction),
      (pair) => this.memberships.createInTransaction(user.id, pair, principal, transaction),
      (id, active) =>
        this.memberships.setActiveInTransaction(user.id, id, active, principal, transaction),
    );
    await this.reconcileCollection(
      desired.managementScopes,
      await this.scopeRepository.listByUserId(user.id, transaction),
      (pair) => this.scopes.assertPreservedInTransaction(user.id, pair, transaction),
      (pair) => this.scopes.createInTransaction(user.id, pair, principal, transaction),
      (id, active) =>
        this.scopes.setActiveInTransaction(user.id, id, active, principal, transaction),
    );
    return this.snapshot(user, transaction);
  }

  private async reconcileCollection<T extends Pair>(
    desired: T[],
    current: Relationship[],
    validatePreserved: (pair: T) => Promise<void>,
    create: (pair: T) => Promise<Relationship>,
    transition: (id: string, active: boolean) => Promise<Relationship>,
  ): Promise<void> {
    const desiredKeys = new Set(desired.map(key));
    const existing = new Map(current.map((row) => [key(row), row]));
    for (const row of ordered(current)) {
      if (row.active && !desiredKeys.has(key(row))) await transition(row.id, false);
    }
    for (const pair of ordered(desired)) {
      const row = existing.get(key(pair));
      if (!row) await create(pair);
      else if (!row.active) await transition(row.id, true);
      // Only the same already-active row may retain inactive user/parent lifecycle
      // state. Final-user invariants and parent existence still apply.
      else await validatePreserved(pair);
    }
  }
}
