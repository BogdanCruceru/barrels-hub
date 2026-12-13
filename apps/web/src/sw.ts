import { claimCommunicationSignal } from "./communications/communication-signal";
import { ask, buildId, holdMs, protocol, request as updateRequest, windowLock, type UpdateRequest } from "./pwa-handoff";
import { openSharedFiles, shareResultRoute, shareTargetPath, type ShareResult } from "./share-target/protocol";
import { receiveSharedFiles } from "./share-target/receive";
import {
  allowedPushNotificationTarget,
  parsePushPayload,
  pushNotificationOptions,
  pushNotificationTitle,
} from "./push-payload";

interface PrecacheEntry {
  revision?: string | null;
  url: string;
}

interface WorkerClient {
  id: string;
  visibilityState?: DocumentVisibilityState;
  postMessage(message: unknown, transfer?: Transferable[]): void;
  focus(): Promise<WorkerClient>;
  navigate(url: string): Promise<WorkerClient | null>;
  url: string;
}

interface PushWorkerScope {
  __WB_MANIFEST: Array<PrecacheEntry | string>;
  addEventListener(type: string, listener: (event: never) => void): void;
  caches: CacheStorage;
  clients: {
    matchAll(options: { includeUncontrolled: boolean; type: "window" }): Promise<WorkerClient[]>;
    openWindow(url: string): Promise<WorkerClient | null>;
  };
  location: Location;
  registration: {
    active: ServiceWorker | null;
    showNotification(title: string, options: NotificationOptions): Promise<void>;
  };
  skipWaiting(): Promise<void>;
}

interface WorkerExtendableEvent {
  waitUntil(promise: Promise<unknown>): void;
}

interface WorkerFetchEvent extends WorkerExtendableEvent {
  clientId?: string;
  replacesClientId?: string;
  request: Request;
  respondWith(response: Promise<Response>): void;
}

interface WorkerMessageEvent {
  data?: UpdateRequest;
  ports: MessagePort[];
  source: WorkerClient | null;
  waitUntil(promise: Promise<unknown>): void;
}

interface WorkerNotificationClickEvent extends WorkerExtendableEvent {
  notification: {
    close(): void;
    data?: { url?: unknown };
  };
}

interface WorkerPushEvent extends WorkerExtendableEvent {
  data?: { json(): unknown };
}

declare const self: {
  __WB_MANIFEST: Array<PrecacheEntry | string>;
};

const worker = globalThis as unknown as PushWorkerScope;
const precacheManifest = self.__WB_MANIFEST;
const precacheUrls = [
  ...new Set(
    precacheManifest.map((entry) => (typeof entry === "string" ? entry : entry.url)),
  ),
];

const cachePrefix = "barrels-static-";
const cacheName = cachePrefix + buildId;
const upgradeReceipt = "/.pwa-upgrade-" + buildId;
const windows = () => worker.clients.matchAll({type: "window", includeUncontrolled: true});
async function coversOpenWindows(votes: unknown[]) {
  if (!navigator.locks?.query) return false;
  const prefix = windowLock + "/";
  const locks = (await navigator.locks.query()).held?.filter(lock => lock.name?.startsWith(prefix));
  const expected = new Set(votes.filter((value): value is string => typeof value === "string"));
  return !!locks?.length && expected.size === votes.length && locks.length === expected.size &&
    locks.every(lock => expected.has(lock.name!.slice(prefix.length)));
}
const precachedPaths = new Set(precacheUrls.map(url => new URL(url, worker.location.origin).pathname));

worker.addEventListener("install", ((event: WorkerExtendableEvent) => {
  event.waitUntil((async () => {
    const html = await fetch(new Request("index.html", { cache: "reload" }));
    const source = await html.clone().text();
    if (!html.ok || !source.includes(`name="pwa-build" content="${buildId}"`)) {
      throw new Error("Incomplete PWA shell");
    }
    const entries = [...source.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(match => match[1]!);
    if (!entries.some(path => path.endsWith(".js")) || entries.some(path => !precachedPaths.has(path))) {
      throw new Error("Missing PWA entrypoint");
    }
    const cache = await worker.caches.open(cacheName);
    await cache.addAll(precacheUrls.filter(url => new URL(url, worker.location.origin).pathname !== "/index.html")
      .map(url => new Request(url, { cache: "reload" })));
    for (const path of entries) {
      const type = (await cache.match(path))?.headers.get("content-type") ?? "";
      if ((path.endsWith(".js") && !/javascript|ecmascript/i.test(type)) ||
          (path.endsWith(".css") && !type.includes("text/css"))) throw new Error("Invalid PWA asset response");
    }
    await cache.put("index.html", html);
    if (worker.registration.active) await cache.put(upgradeReceipt, new Response("1"));
  })());
}) as never);

worker.addEventListener("activate", ((event: WorkerExtendableEvent) => {
  event.waitUntil((async () => {
    // Keep every predecessor's assets while a window might still execute that bundle.
    if ((await windows()).length || !navigator.locks?.query) return;
    const lifetimeLocks = (await navigator.locks.query()).held;
    if (!lifetimeLocks || lifetimeLocks.some(lock => lock.name?.startsWith(windowLock + "/"))) return;
    for (const name of await worker.caches.keys()) {
      if (name.startsWith(cachePrefix) && name !== cacheName) await worker.caches.delete(name);
    }
  })());
}) as never);

worker.addEventListener("fetch", ((event: WorkerFetchEvent) => {
  const url = new URL(event.request.url);
  if (url.origin !== worker.location.origin) return;
  if (event.request.method === "POST" && url.pathname === shareTargetPath) {
    event.respondWith(handleShare(event, url));
    return;
  }
  if (event.request.method !== "GET" || url.pathname === "/api" || url.pathname.startsWith("/api/")) return;
  const shell = event.request.mode === "navigate" && !url.pathname.split("/").pop()?.includes(".");
  const hashedAsset = url.pathname.startsWith("/assets/");
  if (!shell && !hashedAsset && !precachedPaths.has(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await worker.caches.open(cacheName);
    const current = await cache.match(shell ? "index.html" : event.request);
    if (current) return current;
    if (hashedAsset) {
      for (const name of await worker.caches.keys()) {
        if (!name.startsWith(cachePrefix) || name === cacheName) continue;
        const previous = await (await worker.caches.open(name)).match(event.request);
        if (previous) return previous;
      }
    }
    return fetch(event.request);
  })());
}) as never);

async function handleShare(event: WorkerFetchEvent, url: URL): Promise<Response> {
  const site = event.request.headers.get("sec-fetch-site");
  const origin = event.request.headers.get("origin");
  if (url.search || event.request.mode !== "navigate" || (site && site !== "none" && site !== "same-origin") ||
      (origin && origin !== "null" && origin !== url.origin)) {
    return new Response(null, { status: 403 });
  }
  const result = await receiveSharedFiles(event.request).catch((): ShareResult => ({ error: "unavailable" }));
  const peers = await windows();
  const replaced = event.replacesClientId || event.clientId;
  const peer = peers.find(client => client.id === replaced) ??
    peers.find(client => client.visibilityState === "visible");
  if (peer && await ask(peer, { action: openSharedFiles, result }, 800) === true) {
    // Keep an existing editor mounted when the browser reuses its window.
    return new Response(null, { status: 204 });
  }
  return Response.redirect(new URL(shareResultRoute(result), url.origin), 303);
}

let coordinating = false;
async function tryActivate(): Promise<boolean> {
  if (coordinating) return false;
  coordinating = true;
  const attempt = crypto.randomUUID();
  let clients: WorkerClient[] = [];
  let accepted = false;
  try {
    clients = await windows();
    if (!clients.length) return false;
    const votes = (action: "check" | "hold", until?: number) =>
      Promise.all(clients.map(client => ask(client, updateRequest(action, {attempt, until}))));
    const checked = await votes("check");
    if (!(await coversOpenWindows(checked))) return false;
    const until = Date.now() + holdMs;
    const held = await votes("hold", until);
    if (!held.every((id, index) => id === checked[index])) return false;
    const last = await windows();
    if (!(await coversOpenWindows(held)) || Date.now() >= until - 1500 ||
        last.some(c => !clients.some(peer => peer.id === c.id))) return false;
    await worker.skipWaiting();
    accepted = true;
    return true;
  } finally {
    coordinating = false;
    if (!accepted) for (const c of clients) c.postMessage(updateRequest("release", {attempt}));
  }
}

worker.addEventListener("message", ((event: WorkerMessageEvent) => {
  if (event.data?.protocol !== protocol || !event.source) return;
  const reply = event.ports[0];
  if (!reply) return;
  if (event.data.action === "version") event.waitUntil((async () => {
    const cache = await worker.caches.open(cacheName);
    reply.postMessage({ id: buildId, upgrade: Boolean(await cache.match(upgradeReceipt)) });
  })());
  if (event.data.action === "attempt") {
    event.waitUntil(tryActivate().then(ok => reply.postMessage(ok), () => reply.postMessage(false)));
  }
}) as never);

worker.addEventListener("push", ((event: WorkerPushEvent) => {
  let payload = null;
  try {
    payload = parsePushPayload(event.data?.json());
  } catch {
    return;
  }
  if (!payload) return;
  const notification = payload;
  event.waitUntil((async () => {
    const options = pushNotificationOptions(notification);
    if ("conversationId" in notification && await claimCommunicationSignal(notification.eventId) === "duplicate") {
      // userVisibleOnly requires a visible notification. Replace its existing tag
      // silently when this browser already presented the same delivery group.
      options.silent = true;
    }
    await worker.registration.showNotification(pushNotificationTitle(notification), options);
  })());
}) as never);

worker.addEventListener("notificationclick", ((event: WorkerNotificationClickEvent) => {
  event.notification.close();
  const target = allowedPushNotificationTarget(
    event.notification.data?.url,
    worker.location.origin,
  );
  if (!target) return;

  event.waitUntil(
    worker.clients
      .matchAll({ includeUncontrolled: true, type: "window" })
      .then(async (clients) => {
        const existing = clients.find((client) => {
          try {
            return new URL(client.url).href === new URL(target,worker.location.origin).href;
          } catch {
            return false;
          }
        });
        if (existing && !target.startsWith("/communications/")) {
          await existing.focus();
          return;
        }
        // Chrome can retain the last document URL after client-side navigation.
        // Let the app check its live route and draft even when the worker URL matches.
        const peer=existing ?? clients.find(c=>new URL(c.url).origin===worker.location.origin);
        if(peer){
          await peer.focus();
          if(await ask(peer,{action:"barrels-open-notification",url:target})===true)return;
        }
        await worker.clients.openWindow(target);
      }),
  );
}) as never);
