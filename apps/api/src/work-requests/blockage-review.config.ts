import { Injectable, type OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

const DEFAULT_INITIAL_REVIEW_HOURS = 2;

@Injectable()
export class BlockageReviewConfig implements OnModuleInit {
  constructor(private readonly config: ConfigService) {}

  get initialReviewHours(): number {
    const configured = this.config.get<string>("BLOCKAGE_INITIAL_REVIEW_HOURS");
    if (configured === undefined) return DEFAULT_INITIAL_REVIEW_HOURS;
    const parsed = Number(configured);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new Error("BLOCKAGE_INITIAL_REVIEW_HOURS trebuie să fie un număr pozitiv de ore.");
    }
    return parsed;
  }

  onModuleInit(): void {
    void this.initialReviewHours;
  }
}

export { DEFAULT_INITIAL_REVIEW_HOURS };
