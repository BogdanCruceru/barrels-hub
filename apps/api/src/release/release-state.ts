import { AsyncLocalStorage } from "node:async_hooks";
import type { CallHandler, ExecutionContext, NestInterceptor } from "@nestjs/common";
import { Logger, ServiceUnavailableException } from "@nestjs/common";
import { Observable } from "rxjs";

export type DrainResult = { status: "COMPLETE" | "INCOMPLETE"; pending: number; unresolved: number };
export function releaseMode(value: unknown): "normal" | "maintenance" {
  if (value === undefined || value === "normal") return "normal";
  if (value === "maintenance") return "maintenance";
  throw new Error("Invalid API_RELEASE_MODE");
}
export function schemaPolicy(value: unknown): "verify" | "apply" {
  if (value === undefined || value === "verify") return "verify";
  if (value === "apply") return "apply";
  throw new Error("Invalid API_SCHEMA_POLICY");
}
export function connectionTag(value: unknown): string {
  if (value === undefined) return "barrels-api:unidentified";
  if (typeof value !== "string" || !/^[a-zA-Z0-9._-]{1,48}$/.test(value)) throw new Error("Invalid API_RELEASE_ID");
  return `barrels-api:${value}`;
}

const transportErrorCodes = new Set([
  "ECONNRESET", "ECONNREFUSED", "EPIPE", "ETIMEDOUT", "EAI_AGAIN",
  "ENOTFOUND", "EHOSTUNREACH", "ENETUNREACH",
]);
const postgresErrorClasses = new Set([
  "00", "01", "02", "03", "08", "09", "0A", "0B", "0F", "0L", "0P", "0Z",
  "20", "21", "22", "23", "24", "25", "26", "27", "28", "2B", "2D", "2F",
  "34", "38", "39", "3B", "3D", "3F", "40", "42", "44", "53", "54", "55",
  "57", "58", "72", "F0", "HV", "P0", "XX",
]);

/** Diagnostics only: never classify an operation's outcome from this value. */
export function safeReleaseErrorCode(error: unknown): string {
  try {
    const code = (error as { code?: unknown } | null)?.code;
    if (typeof code === "string" && (
      (/^[0-9A-Z]{5}$/.test(code) && postgresErrorClasses.has(code.slice(0, 2))) || transportErrorCodes.has(code)
    )) {
      return code;
    }
  } catch { /* An error accessor must not replace the original failure. */ }
  return "unclassified";
}

const loggedUnresolvedCategories = new Set([
  "database_statement_outcome_unknown", "database_commit_unknown", "database_rollback_unknown",
  "attachment_cycle_rejected", "attachment_transition_unresolved", "attachment_cycle_failed_during_drain",
  "attachment_cleanup_rejected", "attachment_cleanup_failed_during_drain",
  "push_cycle_failed_during_drain", "push_delivery_outcome_unknown", "worker_stop_failed",
]);

interface HttpTicket { id: symbol; handled: boolean }
const ticket = Symbol("release-admission");
type AdmissionRequest = { method: string; path: string; [ticket]?: HttpTicket };

/** One process only. No cross-replica or PostgreSQL writer-exclusion claim. */
export class ReleaseState implements NestInterceptor {
  private readonly logger = new Logger(ReleaseState.name);
  private readonly context = new AsyncLocalStorage<symbol>();
  private readonly active = new Set<symbol>();
  private readonly stops = new Set<() => void>();
  private readonly unresolved = new Set<string>();
  private phase: "STARTING" | "SERVING" | "DRAINING" = "STARTING";
  get draining(): boolean { return this.phase === "DRAINING"; }
  get ready(): boolean { return this.phase === "SERVING" && !this.unresolved.size; }
  serve(): void { if (!this.draining) this.phase = "SERVING"; }
  markUnresolved(category: string): void {
    const first = this.unresolved.size === 0;
    const added = !this.unresolved.has(category);
    const phase = this.phase;
    this.unresolved.add(category);
    if (!this.draining) this.beginDrain();
    if (added) {
      try {
        this.logger.error({
          event: "release_unresolved",
          category: loggedUnresolvedCategories.has(category) ? category : "unclassified",
          first, phase, unresolved: this.unresolved.size,
        });
      } catch { /* Logging cannot prevent the release gate from closing. */ }
    }
  }
  onStop(stop: () => void): void { this.stops.add(stop); }
  beginDrain(): void {
    this.phase = "DRAINING";
    for (const stop of this.stops) {
      try { stop(); } catch { this.markUnresolved("worker_stop_failed"); }
    }
  }
  async drain(timeoutMs = 25_000): Promise<DrainResult> {
    this.beginDrain();
    const end = Date.now() + timeoutMs;
    while (this.active.size && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 10));
    return { status: this.active.size || this.unresolved.size ? "INCOMPLETE" : "COMPLETE",
      pending: this.active.size, unresolved: this.unresolved.size };
  }
  async work<T>(work: () => Promise<T>): Promise<T> {
    if (this.draining) throw new ServiceUnavailableException({ error: "release_draining" });
    const id = Symbol(); this.active.add(id);
    try { return await this.context.run(id, work); } finally { this.active.delete(id); }
  }
  async database<T>(work: () => Promise<T>): Promise<T> {
    if (this.draining && !this.active.has(this.context.getStore()!))
      throw new ServiceUnavailableException({ error: "release_draining" });
    const id = Symbol(); this.active.add(id);
    try { return await work(); } finally { this.active.delete(id); }
  }
  admission(req: AdmissionRequest, res: { once(event: string, callback: () => void): unknown; status(code:number): {json(body:unknown):unknown} }, next: () => void): void {
    if (req.method === "GET" && ["/api/v1/health", "/api/v1/health/live", "/api/v1/health/ready"].includes(req.path)) { next(); return; }
    if (!this.ready) { res.status(503).json({error:"release_unavailable",message:"Serviciul este în mentenanță. Păstrează operațiunile neconfirmate."}); return; }
    const value: HttpTicket = {id:Symbol(),handled:false}; req[ticket]=value; this.active.add(value.id);
    // A closed socket is not completion. Rejected guards/404 release on finish;
    // disconnected requests not reaching a handler remain conservatively pending.
    res.once("finish", () => { if (!value.handled) this.active.delete(value.id); });
    this.context.run(value.id,next);
  }
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const value = context.switchToHttp().getRequest<AdmissionRequest>()[ticket];
    if (!value) return next.handle();
    value.handled = true;
    return new Observable(observer => {
      const done=()=>this.active.delete(value.id);
      // Keep the source subscription alive after an HTTP consumer disconnects.
      this.context.run(value.id,()=>{
        try { next.handle().subscribe({next:item=>observer.next(item),error:error=>{done();observer.error(error);},complete:()=>{done();observer.complete();}}); }
        catch(error) { done();observer.error(error); }
      });
    });
  }
}
