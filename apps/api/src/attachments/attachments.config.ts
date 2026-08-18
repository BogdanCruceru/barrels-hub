import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

@Injectable()
export class AttachmentsConfig {
  constructor(private readonly config: ConfigService) {}

  get enabled(): boolean {
    return this.config.get<string>("ATTACHMENTS_ENABLED", "false").trim().toLowerCase() === "true";
  }
}
