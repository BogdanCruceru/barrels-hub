import { Controller, Get } from "@nestjs/common";
import { DatabaseService } from "./database/database.service";

@Controller("health")
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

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
