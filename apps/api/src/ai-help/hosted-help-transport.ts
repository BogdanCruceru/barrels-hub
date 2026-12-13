import type { IncomingMessage } from "node:http";
import { request } from "node:https";
import type { TLSSocket } from "node:tls";
import {
  HelpDispatchRefused, HelpTransportError, helpCountBody, helpRequestReference, operationalCountBody,
  type AiHelpTransport, type BeforeHelpDispatch, type HelpWireResult,
} from "./help-bridge";
import { maxHelpPayloadBytes, type HelpProviderPayload } from "./help-provider";
import type { HostedHelpConfig } from "./hosted-help-config";
import { routingByteLimit, synthesisByteLimit } from "./operational-limits";
import type { HostedOperationalEvidence } from "./hosted-operational-evidence";
import { semanticPayloadBytes, type HostedSemanticQualification } from "./hosted-semantic-qualification";

export class HostedHelpTransport implements AiHelpTransport {
  readonly routingOnly = true;

  constructor(private readonly config: Pick<HostedHelpConfig, "apiKey" | "project" | "organization">, private readonly open = request,
    private readonly operationalEvidence?: HostedOperationalEvidence,
    private readonly qualification?: HostedSemanticQualification | null) {}

  count(payload: HelpProviderPayload, beforeDispatch: BeforeHelpDispatch) {
    return this.invoke(true, helpCountBody(payload), maxHelpPayloadBytes, 15_000, beforeDispatch);
  }

  generate(payload: HelpProviderPayload, timeoutMs: number, beforeDispatch: BeforeHelpDispatch) {
    return this.invoke(false, payload, maxHelpPayloadBytes, timeoutMs, beforeDispatch);
  }

  countOperational(payload: Record<string, unknown>, synthesis: boolean, beforeDispatch: BeforeHelpDispatch) {
    if (synthesis && !this.operationalEvidence?.permits(payload)) return Promise.reject(new HelpDispatchRefused("disabled"));
    return this.invoke(true, operationalCountBody(payload), synthesis ? synthesisByteLimit : routingByteLimit, 15_000, beforeDispatch);
  }

  operational(payload: Record<string, unknown>, synthesis: boolean, timeoutMs: number, beforeDispatch: BeforeHelpDispatch) {
    if (synthesis && !this.operationalEvidence?.permits(payload)) return Promise.reject(new HelpDispatchRefused("disabled"));
    return this.invoke(false, payload, synthesis ? synthesisByteLimit : routingByteLimit, timeoutMs, beforeDispatch);
  }

  semantic(payload: Record<string, unknown>, count: boolean, timeoutMs: number, beforeDispatch: BeforeHelpDispatch) {
    if (!this.qualification?.permits(payload)) return Promise.reject(new HelpDispatchRefused("disabled"));
    return this.invoke(count, count ? operationalCountBody(payload) : payload, semanticPayloadBytes, timeoutMs,
      beforeDispatch, () => this.qualification?.permits(payload) === true);
  }

  private invoke(count: boolean, payload: object, maxBytes: number, timeoutMs: number, beforeDispatch: BeforeHelpDispatch,
    canSend?: () => boolean) {
    const bytes = Buffer.from(JSON.stringify(payload), "utf8");
    if (bytes.length > maxBytes || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) {
      return Promise.reject(new HelpTransportError("unavailable"));
    }

    const dayMs = 24 * 60 * 60 * 1000;
    const utcDayEnd = (Math.floor(Date.now() / dayMs) + 1) * dayMs;
    return new Promise<HelpWireResult>((resolve, reject) => {
      let closed = false;
      const fail = (error: unknown) => {
        if (closed) return;
        closed = true;
        clearTimeout(deadline);
        reject(error);
        outgoing.destroy();
      };
      const finish = (result: HelpWireResult) => {
        if (closed) return;
        closed = true;
        clearTimeout(deadline);
        resolve(result);
      };
      const received = (response: IncomingMessage) => {
        const http = response.statusCode ?? 0;
        if (http < 100 || http > 599) {
          fail(new HelpTransportError("unavailable"));
          return;
        }
        const requestReference = helpRequestReference(response.headers["x-request-id"]);
        if (http !== 200) {
          finish({ http, requestReference, body: null });
          response.destroy();
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > 64_000) fail(new HelpTransportError("unavailable"));
          else chunks.push(chunk);
        });
        response.on("error", () => fail(new HelpTransportError("unavailable")));
        response.on("aborted", () => fail(new HelpTransportError("unavailable")));
        response.on("end", () => {
          try { finish({ http, requestReference, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) }); }
          catch { fail(new HelpTransportError("unavailable")); }
        });
      };
      const outgoing = this.open({
        hostname: "api.openai.com", servername: "api.openai.com", port: 443, method: "POST",
        path: count ? "/v1/responses/input_tokens" : "/v1/responses",
        agent: false, rejectUnauthorized: true, minVersion: "TLSv1.2",
        headers: {
          Authorization: "Bearer " + this.config.apiKey, "OpenAI-Project": this.config.project,
          "OpenAI-Organization": this.config.organization, "Content-Type": "application/json",
          "Content-Length": bytes.length, Accept: "application/json",
        },
      }, received);
      const deadline = setTimeout(() => fail(new HelpTransportError("timeout")), timeoutMs);
      outgoing.on("error", () => fail(new HelpTransportError("unavailable")));
      outgoing.once("socket", (socket: TLSSocket) => {
        socket.once("secureConnect", () => {
          if (closed) return;
          if (!socket.authorized) {
            fail(new HelpTransportError("unavailable"));
            return;
          }
          // No application bytes are written until TLS and the final dispatch guard have passed.
          void beforeDispatch().then(() => {
            if (closed) return;
            if (Date.now() >= utcDayEnd || canSend?.() === false) {
              fail(new HelpDispatchRefused("disabled"));
              return;
            }
            try { outgoing.end(bytes); }
            catch { fail(new HelpTransportError("unavailable")); }
          }, fail);
        });
      });
    });
  }
}
