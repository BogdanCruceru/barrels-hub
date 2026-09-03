import type {
  AdminTaskResponsibleDivisionCurrentDto,
  AdminTaskResponsibleDivisionOptionDto,
  AdminTaskResponsibleDivisionOptionsDto,
  AdminTaskResponsibleDivisionResultDto,
  AuthPrincipal,
  TaskDto,
} from "@barrels/contracts";
import { adminSetTaskResponsibleDivisionSchema } from "@barrels/contracts";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { isUUID } from "class-validator";
import { AuditService } from "../audit/audit.service";
import { AuthorizationService } from "../authorization/authorization.service";
import {
  AdminTaskResponsibleDivisionRepository,
  type ResponsibleDivisionRecord,
} from "./admin-task-responsible-division.repository";

const ACTIVE_TASK_STATUSES = new Set(["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"]);

function compareOptions(
  left: AdminTaskResponsibleDivisionOptionDto,
  right: AdminTaskResponsibleDivisionOptionDto,
): number {
  return (
    left.name.localeCompare(right.name, "ro") ||
    left.code.localeCompare(right.code, "ro") ||
    left.divisionId.localeCompare(right.divisionId)
  );
}

@Injectable()
export class AdminTaskResponsibleDivisionService {
  constructor(
    private readonly audit: AuditService,
    private readonly authorization: AuthorizationService,
    private readonly repository: AdminTaskResponsibleDivisionRepository,
  ) {}

  async options(
    taskId: string,
    principal: AuthPrincipal,
  ): Promise<AdminTaskResponsibleDivisionOptionsDto> {
    this.authorization.assertCanClassifyTaskResponsibleDivision(principal);
    this.assertTaskId(taskId);
    const task = await this.repository.findTaskById(taskId);
    this.assertTaskVisible(task, principal);

    const location = await this.repository.findLocationById(task.locationId);
    if (!location) throw this.taskNotFound();

    const current = task.responsibleDivisionId
      ? await this.repository.findDivisionById(task.responsibleDivisionId)
      : undefined;
    const selectable =
      ACTIVE_TASK_STATUSES.has(task.status) && !location.active
        ? []
        : await this.repository.listSelectableDivisions(task.locationId);

    return {
      currentResponsibleDivision: current ? this.currentDto(current) : null,
      locationId: task.locationId,
      options: selectable.sort(compareOptions),
      taskId: task.id,
    };
  }

  async classify(
    taskId: string,
    rawInput: unknown,
    principal: AuthPrincipal,
  ): Promise<AdminTaskResponsibleDivisionResultDto> {
    this.authorization.assertCanClassifyTaskResponsibleDivision(principal);
    this.assertTaskId(taskId);
    const parsed = adminSetTaskResponsibleDivisionSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        error: "responsible_division_invalid",
        fields: parsed.error.flatten().fieldErrors,
        message: "Divizia responsabilă trebuie să fie un UUID valid și nenul.",
      });
    }

    return this.repository.withLockedTask(taskId, async (task, transaction) => {
      this.assertTaskVisible(task, principal);
      const requestedId = parsed.data.responsibleDivisionId;

      if (task.responsibleDivisionId === requestedId) {
        const current = await this.repository.findDivisionById(requestedId, transaction);
        if (!current) throw this.invalidDivision();
        return this.resultDto(task.id, current);
      }

      const mapping = await this.repository.findMapping(
        task.locationId,
        requestedId,
        transaction,
        true,
      );
      const location = await this.repository.findLocationById(task.locationId, transaction, true);
      if (!location) throw this.taskNotFound();
      const selected = await this.repository.findDivisionById(requestedId, transaction, true);
      if (!selected) throw this.invalidDivision();
      if (ACTIVE_TASK_STATUSES.has(task.status) && !location.active) {
        throw this.locationInactive();
      }
      if (!selected.active) throw this.divisionInactive();
      if (!mapping) throw this.notMapped();
      if (!mapping.active) throw this.mappingInactive();

      const previous = task.responsibleDivisionId
        ? await this.repository.findDivisionById(task.responsibleDivisionId, transaction)
        : undefined;
      const saved = await this.repository.setResponsibleDivision(task.id, selected.id, transaction);
      if (!saved) throw this.taskNotFound();

      await this.audit.record(
        {
          action: previous ? "task.responsible_division_changed" : "task.responsible_division_set",
          actorId: principal.userId,
          metadata: {
            locationId: task.locationId,
            newDivisionCode: selected.code,
            newDivisionId: selected.id,
            oldDivisionCode: previous?.code ?? null,
            oldDivisionId: previous?.id ?? null,
            taskStatus: task.status,
          },
          resourceId: task.id,
          resourceType: "task",
        },
        transaction,
      );

      return this.resultDto(saved.id, selected);
    });
  }

  private assertTaskId(taskId: string): void {
    if (!isUUID(taskId)) {
      throw new BadRequestException({
        error: "responsible_division_invalid",
        fields: { taskId: ["ID-ul taskului trebuie să fie un UUID valid."] },
      });
    }
  }

  private assertTaskVisible(
    task: TaskDto | undefined,
    principal: AuthPrincipal,
  ): asserts task is TaskDto {
    if (!task || !principal.locationIds.includes(task.locationId)) {
      throw this.taskNotFound();
    }
  }

  private currentDto(division: ResponsibleDivisionRecord): AdminTaskResponsibleDivisionCurrentDto {
    return {
      active: division.active,
      code: division.code,
      id: division.id,
      name: division.name,
    };
  }

  private resultDto(
    taskId: string,
    division: ResponsibleDivisionRecord,
  ): AdminTaskResponsibleDivisionResultDto {
    return {
      responsibleDivisionCode: division.code,
      responsibleDivisionId: division.id,
      responsibleDivisionName: division.name,
      taskId,
    };
  }

  private taskNotFound(): NotFoundException {
    return new NotFoundException({
      error: "task_not_found",
      message: "Taskul nu a fost găsit.",
    });
  }

  private invalidDivision(): BadRequestException {
    return new BadRequestException({
      error: "responsible_division_invalid",
      message: "Divizia responsabilă nu există.",
    });
  }

  private notMapped(): ConflictException {
    return new ConflictException({
      error: "responsible_division_not_mapped_to_location",
      message: "Divizia nu este asociată locației taskului.",
    });
  }

  private divisionInactive(): ConflictException {
    return new ConflictException({
      error: "responsible_division_inactive",
      message: "Divizia responsabilă trebuie să fie activă.",
    });
  }

  private mappingInactive(): ConflictException {
    return new ConflictException({
      error: "responsible_division_mapping_inactive",
      message: "Asocierea dintre locație și divizie trebuie să fie activă.",
    });
  }

  private locationInactive(): ConflictException {
    return new ConflictException({
      error: "responsible_division_location_inactive",
      message: "Locația unui task activ trebuie să fie activă.",
    });
  }
}
