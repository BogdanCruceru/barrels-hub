import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { DatabaseService } from "../database/database.service";
import type { AuthenticatedRequest } from "../auth/auth.guard";

@Injectable()
export class CommunicationRateGuard implements CanActivate {
  constructor(private readonly db: DatabaseService) {}
  private readonly windows = new Map<string, { until: number; count: number }>();
  private nextSweep = 0;
  canActivate(ctx: ExecutionContext) {
    if (!this.db.enabled)
      throw new ServiceUnavailableException("Stocarea persistentă este indisponibilă.");
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>(),
      now = Date.now();
    if (now >= this.nextSweep) {
      for (const [key, value] of this.windows) if (value.until <= now) this.windows.delete(key);
      this.nextSweep = now + 60000;
    }
    const media = req.method === "POST" && req.path.includes("/media"),
      key = req.principal.userId + (media ? ":media" : ":requests");
    let bucket = this.windows.get(key);
    if (!bucket || bucket.until <= now) {
      bucket = { until: now + 60000, count: 0 };
      this.windows.set(key, bucket);
    }
    if (++bucket.count > (media ? 80 : 180))
      throw new HttpException("Prea multe cereri. Reîncearcă peste un minut.", 429);
    return true;
  }
}
