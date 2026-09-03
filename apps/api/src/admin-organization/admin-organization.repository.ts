import type { AdminDivisionDto, AdminLocationDto } from "@barrels/contracts";
import { Injectable } from "@nestjs/common";
import type { QueryResultRow } from "pg";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";

interface CatalogRow extends QueryResultRow {
  active: boolean;
  code: string;
  created_at: Date | string;
  id: string;
  name: string;
  updated_at: Date | string;
}

type CatalogKind = "division" | "location";
type QueryExecutor = Pick<DatabaseTransaction, "query">;

function iso(value: Date | string): string {
  return new Date(value).toISOString();
}

function fromRow(row: CatalogRow): AdminLocationDto {
  return {
    active: row.active,
    code: row.code,
    createdAt: iso(row.created_at),
    id: row.id,
    name: row.name,
    updatedAt: iso(row.updated_at),
  };
}

function postgresError(error: unknown): { code?: string; constraint?: string } | undefined {
  if (!error || typeof error !== "object") return undefined;
  return error as { code?: string; constraint?: string };
}

export class CatalogCodeConflictError extends Error {
  constructor(readonly kind: CatalogKind) {
    super(`${kind}_code_conflict`);
    this.name = "CatalogCodeConflictError";
  }
}

@Injectable()
export class AdminOrganizationRepository {
  constructor(private readonly database: DatabaseService) {}

  transaction<Result>(
    work: (transaction: DatabaseTransaction) => Promise<Result>,
  ): Promise<Result> {
    return this.database.transaction(work);
  }

  async listLocations(): Promise<AdminLocationDto[]> {
    const result = await this.database.query<CatalogRow>(
      `SELECT id, code, name, active, created_at, updated_at
       FROM locations
       ORDER BY code, name, id`,
    );
    return result.rows.map(fromRow);
  }

  async findLocationById(
    id: string,
    transaction?: DatabaseTransaction,
    forUpdate = false,
  ): Promise<AdminLocationDto | undefined> {
    return this.findById("locations", id, transaction, forUpdate);
  }

  async findLocationByCode(
    code: string,
    transaction?: DatabaseTransaction,
  ): Promise<AdminLocationDto | undefined> {
    return this.findByCode("locations", code, transaction);
  }

  async createLocation(
    input: { code: string; id: string; name: string },
    transaction: DatabaseTransaction,
  ): Promise<AdminLocationDto> {
    try {
      const result = await transaction.query<CatalogRow>(
        `INSERT INTO locations (id, code, name)
         VALUES ($1, $2, $3)
         RETURNING id, code, name, active, created_at, updated_at`,
        [input.id, input.code, input.name],
      );
      const saved = result.rows[0];
      if (!saved) throw new Error("Location insert returned no row.");
      return fromRow(saved);
    } catch (error) {
      const databaseError = postgresError(error);
      if (databaseError?.code === "23505" && databaseError.constraint === "locations_code_unique") {
        throw new CatalogCodeConflictError("location");
      }
      throw error;
    }
  }

  async updateLocationName(
    id: string,
    name: string,
    transaction: DatabaseTransaction,
  ): Promise<AdminLocationDto | undefined> {
    return this.updateName("locations", id, name, transaction);
  }

  async setLocationActive(
    id: string,
    active: boolean,
    transaction: DatabaseTransaction,
  ): Promise<AdminLocationDto | undefined> {
    return this.setActive("locations", id, active, transaction);
  }

  async listDivisions(): Promise<AdminDivisionDto[]> {
    const result = await this.database.query<CatalogRow>(
      `SELECT id, code, name, active, created_at, updated_at
       FROM divisions
       ORDER BY code, name, id`,
    );
    return result.rows.map(fromRow);
  }

  async findDivisionById(
    id: string,
    transaction?: DatabaseTransaction,
    forUpdate = false,
  ): Promise<AdminDivisionDto | undefined> {
    return this.findById("divisions", id, transaction, forUpdate);
  }

  async findDivisionByCode(
    code: string,
    transaction?: DatabaseTransaction,
  ): Promise<AdminDivisionDto | undefined> {
    return this.findByCode("divisions", code, transaction);
  }

  async createDivision(
    input: { code: string; id: string; name: string },
    transaction: DatabaseTransaction,
  ): Promise<AdminDivisionDto> {
    try {
      const result = await transaction.query<CatalogRow>(
        `INSERT INTO divisions (id, code, name)
         VALUES ($1, $2, $3)
         RETURNING id, code, name, active, created_at, updated_at`,
        [input.id, input.code, input.name],
      );
      const saved = result.rows[0];
      if (!saved) throw new Error("Division insert returned no row.");
      return fromRow(saved);
    } catch (error) {
      const databaseError = postgresError(error);
      if (databaseError?.code === "23505" && databaseError.constraint === "divisions_code_unique") {
        throw new CatalogCodeConflictError("division");
      }
      throw error;
    }
  }

  async updateDivisionName(
    id: string,
    name: string,
    transaction: DatabaseTransaction,
  ): Promise<AdminDivisionDto | undefined> {
    return this.updateName("divisions", id, name, transaction);
  }

  async setDivisionActive(
    id: string,
    active: boolean,
    transaction: DatabaseTransaction,
  ): Promise<AdminDivisionDto | undefined> {
    return this.setActive("divisions", id, active, transaction);
  }

  private async findById(
    table: "divisions" | "locations",
    id: string,
    transaction?: DatabaseTransaction,
    forUpdate = false,
  ): Promise<AdminLocationDto | undefined> {
    const executor: QueryExecutor = transaction ?? this.database;
    const result = await executor.query<CatalogRow>(
      `SELECT id, code, name, active, created_at, updated_at
       FROM ${table}
       WHERE id = $1${forUpdate ? " FOR UPDATE" : ""}`,
      [id],
    );
    const row = result.rows[0];
    return row ? fromRow(row) : undefined;
  }

  private async findByCode(
    table: "divisions" | "locations",
    code: string,
    transaction?: DatabaseTransaction,
  ): Promise<AdminLocationDto | undefined> {
    const executor: QueryExecutor = transaction ?? this.database;
    const result = await executor.query<CatalogRow>(
      `SELECT id, code, name, active, created_at, updated_at
       FROM ${table}
       WHERE code = $1`,
      [code],
    );
    const row = result.rows[0];
    return row ? fromRow(row) : undefined;
  }

  private async updateName(
    table: "divisions" | "locations",
    id: string,
    name: string,
    transaction: DatabaseTransaction,
  ): Promise<AdminLocationDto | undefined> {
    const result = await transaction.query<CatalogRow>(
      `UPDATE ${table}
       SET name = $2, updated_at = now()
       WHERE id = $1
       RETURNING id, code, name, active, created_at, updated_at`,
      [id, name],
    );
    const row = result.rows[0];
    return row ? fromRow(row) : undefined;
  }

  private async setActive(
    table: "divisions" | "locations",
    id: string,
    active: boolean,
    transaction: DatabaseTransaction,
  ): Promise<AdminLocationDto | undefined> {
    const result = await transaction.query<CatalogRow>(
      `UPDATE ${table}
       SET active = $2, updated_at = now()
       WHERE id = $1
       RETURNING id, code, name, active, created_at, updated_at`,
      [id, active],
    );
    const row = result.rows[0];
    return row ? fromRow(row) : undefined;
  }
}
