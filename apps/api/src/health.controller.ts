import { Controller, Get, Header, ServiceUnavailableException } from "@nestjs/common";
import { problemTriageWritesEnabled } from "./authorization/independent-request.policy";
import { DatabaseService } from "./database/database.service";

@Controller("health")
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

  @Get("live")
  live(): {status:string} { return {status:"alive"}; }

  @Get("ready")
  @Header("Cache-Control", "no-store")
  async ready() {
    if(!await this.database.readiness()) throw new ServiceUnavailableException({error:"application_not_ready"});
    return {status:"ready", protocols:{reassignment:"reassign-v19-uuid-v1", reconciliation:"reassignment-terminal-v1",
      problemAssignment:"scoped-report-assignment-v1",
      problemTriage:"routed-problems-v1",problemTriageWrites:problemTriageWritesEnabled(),
      ...(this.database.supportsAttachmentDocuments ? {attachmentDocuments: "pdf-v24"} : {}),
      ...(this.database.enabled ? {taskTimeline:"timeline-correction-v1",conversationPhotos:"photos-v22",communications:"communications-v23",communicationWrites:process.env.COMMUNICATIONS_READ_ONLY!=="true"} : {})}};
  }

  @Get()
  health(): { persistent: boolean; service: string; status: string; storage: string } {
    return {
      persistent: this.database.enabled,
      service: "barrels-hub-api",
      status: "ok",
      storage: this.database.storage,
    };
  }
}
