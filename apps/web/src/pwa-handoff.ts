/** Requests between same-origin service workers and windows. A missing answer is a veto. */
import type { openSharedFiles, ShareResult } from "./share-target/protocol";

export const buildId = import.meta.env.VITE_PWA_BUILD_ID as string;
export const protocol = "barrels-pwa-update-v1";
export const windowLock = protocol + "-window";
export const holdMs = 8_000;
export interface UpdateRequest {
  protocol: string;
  action: "version" | "attempt" | "check" | "hold" | "release";
  build: string;
  attempt?: string;
  until?: number;
}
export function request(action: UpdateRequest["action"], fields: Partial<UpdateRequest> = {}): UpdateRequest {
  return { protocol, build: buildId, action, ...fields };
}
export function ask(target: {postMessage(message: unknown, transfer: Transferable[]): void}, message: UpdateRequest | {action:"barrels-open-notification";url:string} | { action: typeof openSharedFiles; result: ShareResult }, timeout = 1800): Promise<unknown> {
  return new Promise(resolve => {
    const channel = new MessageChannel();
    const finish = (value: unknown) => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(value);
    };
    const timer = setTimeout(() => finish(undefined), timeout);
    channel.port1.onmessage = event => finish(event.data);
    try { target.postMessage(message, [channel.port2]); }
    catch { finish(undefined); }
  });
}
