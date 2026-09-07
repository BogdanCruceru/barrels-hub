import type { AdminUserManagementScopeDto, RoleCode } from "@barrels/contracts";
import { Injectable } from "@nestjs/common";
import type { QueryResultRow } from "pg";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";

interface ScopeRow extends QueryResultRow {
  id: string;
  user_id: string;
  location_id: string;
  location_code: string;
  location_name: string;
  division_id: string | null;
  division_code: string | null;
  division_name: string | null;
  active: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface ManagementScopeEntityState extends QueryResultRow {
  id: string;
  active: boolean;
}

export interface ManagementScopeUserState extends ManagementScopeEntityState {
  roles: RoleCode[];
  location_ids: string[];
}

const selectScope = `SELECT scope.id, scope.user_id, scope.location_id, scope.division_id,
  scope.active, scope.created_at, scope.updated_at,
  location.code AS location_code, location.name AS location_name,
  division.code AS division_code, division.name AS division_name
  FROM user_management_scopes scope
  JOIN locations location ON location.id = scope.location_id
  LEFT JOIN divisions division ON division.id = scope.division_id`;

function fromRow(row: ScopeRow): AdminUserManagementScopeDto {
  return {
    id: row.id,
    userId: row.user_id,
    locationId: row.location_id,
    locationCode: row.location_code,
    locationName: row.location_name,
    divisionId: row.division_id,
    divisionCode: row.division_code,
    divisionName: row.division_name,
    active: row.active,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export class ManagementScopeConflictError extends Error {
  constructor() {
    super("management_scope_unique_conflict");
    this.name = "ManagementScopeConflictError";
  }
}

// Configuration persistence only. No operational authorization consumes this repository.
@Injectable()
export class AdminUserManagementScopesRepository {
  constructor(private readonly database: DatabaseService) {}

  transaction<Result>(
    work: (transaction: DatabaseTransaction) => Promise<Result>,
  ): Promise<Result> {
    return this.database.transaction(work);
  }

  async listByUserId(
    userId: string,
    transaction?: DatabaseTransaction,
  ): Promise<AdminUserManagementScopeDto[]> {
    const result = await (transaction ?? this.database).query<ScopeRow>(
      `${selectScope} WHERE scope.user_id = $1
       ORDER BY scope.location_id, scope.division_id NULLS FIRST, scope.id`,
      [userId],
    );
    return result.rows.map(fromRow);
  }

  async findByIdForUpdate(
    id: string,
    transaction: DatabaseTransaction,
  ): Promise<AdminUserManagementScopeDto | undefined> {
    const result = await transaction.query<ScopeRow>(
      `${selectScope} WHERE scope.id = $1 FOR UPDATE OF scope`,
      [id],
    );
    return result.rows[0] ? fromRow(result.rows[0]) : undefined;
  }

  async findByTriple(
    userId: string,
    locationId: string,
    divisionId: string | null,
    transaction?: DatabaseTransaction,
  ): Promise<AdminUserManagementScopeDto | undefined> {
    const result = await (transaction ?? this.database).query<ScopeRow>(
      `${selectScope} WHERE scope.user_id = $1 AND scope.location_id = $2
       AND scope.division_id IS NOT DISTINCT FROM $3::uuid`,
      [userId, locationId, divisionId],
    );
    return result.rows[0] ? fromRow(result.rows[0]) : undefined;
  }

  async create(
    input: { id: string; userId: string; locationId: string; divisionId: string | null },
    transaction: DatabaseTransaction,
  ): Promise<AdminUserManagementScopeDto> {
    try {
      await transaction.query(
        `INSERT INTO user_management_scopes (id, user_id, location_id, division_id, active)
         VALUES ($1, $2, $3, $4, true)`,
        [input.id, input.userId, input.locationId, input.divisionId],
      );
      const saved = await this.findByIdForUpdate(input.id, transaction);
      if (!saved) throw new Error("Management scope insert returned no row.");
      return saved;
    } catch (error) {
      const failure = error as { code?: string; constraint?: string } | null;
      if (
        failure?.code === "23505" &&
        [
          "user_management_scopes_specific_unique",
          "user_management_scopes_location_wide_unique",
        ].includes(failure.constraint ?? "")
      ) {
        throw new ManagementScopeConflictError();
      }
      throw error;
    }
  }

  async setActive(
    id: string,
    active: boolean,
    transaction: DatabaseTransaction,
  ): Promise<AdminUserManagementScopeDto | undefined> {
    await transaction.query(
      `UPDATE user_management_scopes SET active = $2, updated_at = now() WHERE id = $1`,
      [id, active],
    );
    return this.findByIdForUpdate(id, transaction);
  }

  async findUserById(
    id: string,
    transaction?: DatabaseTransaction,
    forUpdate = false,
  ): Promise<ManagementScopeUserState | undefined> {
    const result = await (transaction ?? this.database).query<ManagementScopeUserState>(
      `SELECT id, active, roles, location_ids FROM users WHERE id = $1${forUpdate ? " FOR UPDATE" : ""}`,
      [id],
    );
    return result.rows[0];
  }

  async findLocationById(
    id: string,
    transaction: DatabaseTransaction,
  ): Promise<ManagementScopeEntityState | undefined> {
    const result = await transaction.query<ManagementScopeEntityState>(
      "SELECT id, active FROM locations WHERE id = $1 FOR UPDATE",
      [id],
    );
    return result.rows[0];
  }

  async findDivisionById(
    id: string,
    transaction: DatabaseTransaction,
  ): Promise<ManagementScopeEntityState | undefined> {
    const result = await transaction.query<ManagementScopeEntityState>(
      "SELECT id, active FROM divisions WHERE id = $1 FOR UPDATE",
      [id],
    );
    return result.rows[0];
  }

  async findLocationDivisionByPair(
    locationId: string,
    divisionId: string,
    transaction: DatabaseTransaction,
  ): Promise<ManagementScopeEntityState | undefined> {
    const result = await transaction.query<ManagementScopeEntityState>(
      "SELECT id, active FROM location_divisions WHERE location_id = $1 AND division_id = $2 FOR UPDATE",
      [locationId, divisionId],
    );
    return result.rows[0];
  }
}
