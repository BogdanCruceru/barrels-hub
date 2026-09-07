import type { AdminUserMembershipDto } from "@barrels/contracts";
import { Injectable } from "@nestjs/common";
import type { QueryResultRow } from "pg";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";

interface MembershipRow extends QueryResultRow {
  active: boolean;
  created_at: Date | string;
  division_id: string;
  id: string;
  location_id: string;
  updated_at: Date | string;
  user_id: string;
}

interface StateRow extends QueryResultRow {
  active: boolean;
  id: string;
}

type QueryExecutor = Pick<DatabaseTransaction, "query">;

export interface MembershipEntityState {
  active: boolean;
  id: string;
}

function iso(value: Date | string): string {
  return new Date(value).toISOString();
}

function fromRow(row: MembershipRow): AdminUserMembershipDto {
  return {
    active: row.active,
    createdAt: iso(row.created_at),
    divisionId: row.division_id,
    id: row.id,
    locationId: row.location_id,
    updatedAt: iso(row.updated_at),
    userId: row.user_id,
  };
}

function stateFromRow(row: StateRow | undefined): MembershipEntityState | undefined {
  return row ? { active: row.active, id: row.id } : undefined;
}

function postgresError(error: unknown): { code?: string; constraint?: string } | undefined {
  if (!error || typeof error !== "object") return undefined;
  return error as { code?: string; constraint?: string };
}

export class UserMembershipTripleConflictError extends Error {
  constructor() {
    super("user_membership_triple_conflict");
    this.name = "UserMembershipTripleConflictError";
  }
}

@Injectable()
export class AdminUserMembershipsRepository {
  constructor(private readonly database: DatabaseService) {}

  transaction<Result>(
    work: (transaction: DatabaseTransaction) => Promise<Result>,
  ): Promise<Result> {
    return this.database.transaction(work);
  }

  async listByUserId(
    userId: string,
    transaction?: DatabaseTransaction,
  ): Promise<AdminUserMembershipDto[]> {
    const result = await (transaction ?? this.database).query<MembershipRow>(
      `SELECT id, user_id, location_id, division_id, active, created_at, updated_at
       FROM user_location_divisions
       WHERE user_id = $1
       ORDER BY location_id, division_id, id`,
      [userId],
    );
    return result.rows.map(fromRow);
  }

  async findByIdForUpdate(
    id: string,
    transaction: DatabaseTransaction,
  ): Promise<AdminUserMembershipDto | undefined> {
    const result = await transaction.query<MembershipRow>(
      `SELECT id, user_id, location_id, division_id, active, created_at, updated_at
       FROM user_location_divisions
       WHERE id = $1
       FOR UPDATE`,
      [id],
    );
    const row = result.rows[0];
    return row ? fromRow(row) : undefined;
  }

  async findByTriple(
    userId: string,
    locationId: string,
    divisionId: string,
    transaction?: DatabaseTransaction,
  ): Promise<AdminUserMembershipDto | undefined> {
    const executor: QueryExecutor = transaction ?? this.database;
    const result = await executor.query<MembershipRow>(
      `SELECT id, user_id, location_id, division_id, active, created_at, updated_at
       FROM user_location_divisions
       WHERE user_id = $1 AND location_id = $2 AND division_id = $3`,
      [userId, locationId, divisionId],
    );
    const row = result.rows[0];
    return row ? fromRow(row) : undefined;
  }

  async create(
    input: { divisionId: string; id: string; locationId: string; userId: string },
    transaction: DatabaseTransaction,
  ): Promise<AdminUserMembershipDto> {
    try {
      const result = await transaction.query<MembershipRow>(
        `INSERT INTO user_location_divisions
           (id, user_id, location_id, division_id, active)
         VALUES ($1, $2, $3, $4, true)
         RETURNING id, user_id, location_id, division_id, active, created_at, updated_at`,
        [input.id, input.userId, input.locationId, input.divisionId],
      );
      const saved = result.rows[0];
      if (!saved) throw new Error("User membership insert returned no row.");
      return fromRow(saved);
    } catch (error) {
      const databaseError = postgresError(error);
      if (
        databaseError?.code === "23505" &&
        databaseError.constraint === "user_location_divisions_user_location_division_unique"
      ) {
        throw new UserMembershipTripleConflictError();
      }
      throw error;
    }
  }

  async setActive(
    id: string,
    active: boolean,
    transaction: DatabaseTransaction,
  ): Promise<AdminUserMembershipDto | undefined> {
    const result = await transaction.query<MembershipRow>(
      `UPDATE user_location_divisions
       SET active = $2, updated_at = now()
       WHERE id = $1
       RETURNING id, user_id, location_id, division_id, active, created_at, updated_at`,
      [id, active],
    );
    const row = result.rows[0];
    return row ? fromRow(row) : undefined;
  }

  async findUserById(
    id: string,
    transaction?: DatabaseTransaction,
    forUpdate = false,
  ): Promise<MembershipEntityState | undefined> {
    const executor: QueryExecutor = transaction ?? this.database;
    const result = await executor.query<StateRow>(
      `SELECT id, active
       FROM users
       WHERE id = $1${forUpdate ? " FOR UPDATE" : ""}`,
      [id],
    );
    return stateFromRow(result.rows[0]);
  }

  async findLocationById(
    id: string,
    transaction: DatabaseTransaction,
    forUpdate = false,
  ): Promise<MembershipEntityState | undefined> {
    const result = await transaction.query<StateRow>(
      `SELECT id, active
       FROM locations
       WHERE id = $1${forUpdate ? " FOR UPDATE" : ""}`,
      [id],
    );
    return stateFromRow(result.rows[0]);
  }

  async findDivisionById(
    id: string,
    transaction: DatabaseTransaction,
    forUpdate = false,
  ): Promise<MembershipEntityState | undefined> {
    const result = await transaction.query<StateRow>(
      `SELECT id, active
       FROM divisions
       WHERE id = $1${forUpdate ? " FOR UPDATE" : ""}`,
      [id],
    );
    return stateFromRow(result.rows[0]);
  }

  async findLocationDivisionByPair(
    locationId: string,
    divisionId: string,
    transaction: DatabaseTransaction,
    forUpdate = false,
  ): Promise<MembershipEntityState | undefined> {
    const result = await transaction.query<StateRow>(
      `SELECT id, active
       FROM location_divisions
       WHERE location_id = $1 AND division_id = $2${forUpdate ? " FOR UPDATE" : ""}`,
      [locationId, divisionId],
    );
    return stateFromRow(result.rows[0]);
  }
}
