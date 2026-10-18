import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { DatabaseService } from "./database/database.service";

@Controller("health")
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

  @Get("live")
  live(): {status:string} { return {status:"alive"}; }

  @Get("ready")
  async ready(): Promise<{status:string}> {
    if(!await this.database.readiness()) throw new ServiceUnavailableException({error:"application_not_ready"});
    return {status:"ready"};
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
