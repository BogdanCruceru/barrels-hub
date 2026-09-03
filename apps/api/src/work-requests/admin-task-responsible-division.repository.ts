import type { AdminTaskResponsibleDivisionOptionDto, TaskDto } from "@barrels/contracts";
import { Injectable } from "@nestjs/common";
import type { QueryResultRow } from "pg";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { WorkRequestsRepository } from "./work-requests.repository";

interface DivisionRow extends QueryResultRow {
  active: boolean;
  code: string;
  id: string;
  name: string;
}

interface LocationRow extends QueryResultRow {
  active: boolean;
  id: string;
}

interface MappingRow extends QueryResultRow {
  active: boolean;
  division_id: string;
  location_id: string;
}

type QueryExecutor = Pick<DatabaseTransaction, "query">;

export interface ResponsibleDivisionRecord {
  active: boolean;
  code: string;
  id: string;
  name: string;
}

export interface ResponsibleDivisionLocationRecord {
  active: boolean;
  id: string;
}

export interface ResponsibleDivisionMappingRecord {
  active: boolean;
  divisionId: string;
  locationId: string;
}

export interface ResponsibleDivisionMemoryCatalog {
  divisions: ResponsibleDivisionRecord[];
  locations: ResponsibleDivisionLocationRecord[];
  mappings: ResponsibleDivisionMappingRecord[];
}

function divisionFromRow(row: DivisionRow): ResponsibleDivisionRecord {
  return {
    active: row.active,
    code: row.code,
    id: row.id,
    name: row.name,
  };
}

function mappingKey(locationId: string, divisionId: string): string {
  return `${locationId}:${divisionId}`;
}

@Injectable()
export class AdminTaskResponsibleDivisionRepository {
  private readonly memoryDivisions = new Map<string, ResponsibleDivisionRecord>();
  private readonly memoryLocations = new Map<string, ResponsibleDivisionLocationRecord>();
  private readonly memoryMappings = new Map<string, ResponsibleDivisionMappingRecord>();

  constructor(
    private readonly database: DatabaseService,
    private readonly workRequests: WorkRequestsRepository,
  ) {}

  findTaskById(taskId: string): Promise<TaskDto | undefined> {
    return this.workRequests.findTaskById(taskId);
  }

  withLockedTask<Result>(
    taskId: string,
    work: (
      task: TaskDto | undefined,
      transaction: DatabaseTransaction | undefined,
    ) => Promise<Result>,
  ): Promise<Result> {
    return this.workRequests.withTaskForUpdate(taskId, work);
  }

  async listSelectableDivisions(
    locationId: string,
    transaction?: DatabaseTransaction,
  ): Promise<AdminTaskResponsibleDivisionOptionDto[]> {
    if (this.database.enabled) {
      const executor: QueryExecutor = transaction ?? this.database;
      const result = await executor.query<DivisionRow>(
        `SELECT division.id, division.code, division.name, division.active
         FROM divisions division
         JOIN location_divisions mapping ON mapping.division_id = division.id
         WHERE mapping.location_id = $1
           AND division.active = true
           AND mapping.active = true`,
        [locationId],
      );
      return result.rows.map((row) => ({
        code: row.code,
        divisionId: row.id,
        name: row.name,
      }));
    }

    return [...this.memoryMappings.values()]
      .filter((mapping) => mapping.locationId === locationId && mapping.active)
      .map((mapping) => this.memoryDivisions.get(mapping.divisionId))
      .filter((division): division is ResponsibleDivisionRecord => Boolean(division?.active))
      .map((division) => ({
        code: division.code,
        divisionId: division.id,
        name: division.name,
      }));
  }

  async findDivisionById(
    divisionId: string,
    transaction?: DatabaseTransaction,
    forUpdate = false,
  ): Promise<ResponsibleDivisionRecord | undefined> {
    if (this.database.enabled) {
      const executor: QueryExecutor = transaction ?? this.database;
      const result = await executor.query<DivisionRow>(
        `SELECT id, code, name, active
         FROM divisions
         WHERE id = $1${forUpdate ? " FOR UPDATE" : ""}`,
        [divisionId],
      );
      const row = result.rows[0];
      return row ? divisionFromRow(row) : undefined;
    }
    const division = this.memoryDivisions.get(divisionId);
    return division ? structuredClone(division) : undefined;
  }

  async findLocationById(
    locationId: string,
    transaction?: DatabaseTransaction,
    forUpdate = false,
  ): Promise<ResponsibleDivisionLocationRecord | undefined> {
    if (this.database.enabled) {
      const executor: QueryExecutor = transaction ?? this.database;
      const result = await executor.query<LocationRow>(
        `SELECT id, active
         FROM locations
         WHERE id = $1${forUpdate ? " FOR UPDATE" : ""}`,
        [locationId],
      );
      const row = result.rows[0];
      return row ? { active: row.active, id: row.id } : undefined;
    }
    const location = this.memoryLocations.get(locationId);
    return location ? structuredClone(location) : undefined;
  }

  async findMapping(
    locationId: string,
    divisionId: string,
    transaction?: DatabaseTransaction,
    forUpdate = false,
  ): Promise<ResponsibleDivisionMappingRecord | undefined> {
    if (this.database.enabled) {
      const executor: QueryExecutor = transaction ?? this.database;
      const result = await executor.query<MappingRow>(
        `SELECT location_id, division_id, active
         FROM location_divisions
         WHERE location_id = $1 AND division_id = $2${forUpdate ? " FOR UPDATE" : ""}`,
        [locationId, divisionId],
      );
      const row = result.rows[0];
      return row
        ? {
            active: row.active,
            divisionId: row.division_id,
            locationId: row.location_id,
          }
        : undefined;
    }
    const mapping = this.memoryMappings.get(mappingKey(locationId, divisionId));
    return mapping ? structuredClone(mapping) : undefined;
  }

  setResponsibleDivision(
    taskId: string,
    divisionId: string,
    transaction?: DatabaseTransaction,
  ): Promise<TaskDto | undefined> {
    return this.workRequests.setTaskResponsibleDivision(taskId, divisionId, transaction);
  }

  seedMemoryCatalog(catalog: ResponsibleDivisionMemoryCatalog): void {
    if (this.database.enabled) {
      throw new Error("Catalogul in-memory poate fi configurat numai cu DATA_STORE=memory.");
    }
    this.memoryDivisions.clear();
    this.memoryLocations.clear();
    this.memoryMappings.clear();
    for (const division of catalog.divisions) {
      this.memoryDivisions.set(division.id, structuredClone(division));
    }
    for (const location of catalog.locations) {
      this.memoryLocations.set(location.id, structuredClone(location));
    }
    for (const mapping of catalog.mappings) {
      this.memoryMappings.set(
        mappingKey(mapping.locationId, mapping.divisionId),
        structuredClone(mapping),
      );
    }
  }
}
