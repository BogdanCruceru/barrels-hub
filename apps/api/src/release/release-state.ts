import { AsyncLocalStorage } from "node:async_hooks";
import type { CallHandler, ExecutionContext, NestInterceptor } from "@nestjs/common";
import { ServiceUnavailableException } from "@nestjs/common";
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

interface HttpTicket { id: symbol; handled: boolean }
const ticket = Symbol("release-admission");
type AdmissionRequest = { method: string; path: string; [ticket]?: HttpTicket };

/** One process only. No cross-replica or PostgreSQL writer-exclusion claim. */
export class ReleaseState implements NestInterceptor {
  private readonly context = new AsyncLocalStorage<symbol>();
  private readonly active = new Set<symbol>();
  private readonly stops = new Set<() => void>();
  private readonly unresolved = new Set<string>();
  private phase: "STARTING" | "SERVING" | "DRAINING" = "STARTING";
  get draining(): boolean { return this.phase === "DRAINING"; }
  get ready(): boolean { return this.phase === "SERVING" && !this.unresolved.size; }
  serve(): void { if (!this.draining) this.phase = "SERVING"; }
  markUnresolved(category: string): void { this.unresolved.add(category); if(!this.draining)this.beginDrain(); }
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
