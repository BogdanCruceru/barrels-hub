import {
  allowedTaskNotificationTarget,
  deadlineNotificationOptions,
  deadlinePushNotificationTitle,
  parseDeadlinePushPayload,
} from "./push-payload";

interface PrecacheEntry {
  revision?: string | null;
  url: string;
}

interface WorkerClient {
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
    showNotification(title: string, options: NotificationOptions): Promise<void>;
  };
  skipWaiting(): Promise<void>;
}

interface WorkerExtendableEvent {
  waitUntil(promise: Promise<unknown>): void;
}

interface WorkerFetchEvent extends WorkerExtendableEvent {
  request: Request;
  respondWith(response: Promise<Response>): void;
}

interface WorkerMessageEvent {
  data?: { type?: unknown };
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

function manifestHash(): string {
  const source = precacheManifest
    .map((entry) =>
      typeof entry === "string" ? entry : `${entry.url}:${entry.revision ?? ""}`,
    )
    .join("|");
  let hash = 5381;
  for (let index = 0; index < source.length; index += 1) {
    hash = ((hash << 5) + hash) ^ source.charCodeAt(index);
  }
  return (hash >>> 0).toString(16);
}

const cachePrefix = "barrels-static-";
const cacheName = `${cachePrefix}${manifestHash()}`;
const precachedPaths = new Set(
  precacheUrls.map((url) => new URL(url, worker.location.origin).pathname),
);

worker.addEventListener("install", ((event: WorkerExtendableEvent) => {
  event.waitUntil(
    worker.caches.open(cacheName).then((cache) => cache.addAll(precacheUrls)),
  );
}) as never);

worker.addEventListener("activate", ((event: WorkerExtendableEvent) => {
  event.waitUntil(
    worker.caches.keys().then((names) =>
      Promise.all(
        names
          .filter((name) => name.startsWith(cachePrefix) && name !== cacheName)
          .map((name) => worker.caches.delete(name)),
      ),
    ),
  );
}) as never);

worker.addEventListener("fetch", ((event: WorkerFetchEvent) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    url.origin !== worker.location.origin ||
    url.pathname.startsWith("/api/") ||
    !precachedPaths.has(url.pathname)
  ) {
    return;
  }
  event.respondWith(
    worker.caches.match(event.request).then((cached) => cached ?? fetch(event.request)),
  );
}) as never);

worker.addEventListener("message", ((event: WorkerMessageEvent) => {
  if (event.data?.type === "SKIP_WAITING") void worker.skipWaiting();
}) as never);

worker.addEventListener("push", ((event: WorkerPushEvent) => {
  let payload = null;
  try {
    payload = parseDeadlinePushPayload(event.data?.json());
  } catch {
    return;
  }
  if (!payload) return;
  event.waitUntil(
    worker.registration.showNotification(
      deadlinePushNotificationTitle,
      deadlineNotificationOptions(payload),
    ),
  );
}) as never);

worker.addEventListener("notificationclick", ((event: WorkerNotificationClickEvent) => {
  event.notification.close();
  const target = allowedTaskNotificationTarget(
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
            return new URL(client.url).origin === worker.location.origin;
          } catch {
            return false;
          }
        });
        if (existing) {
          const navigated = await existing.navigate(target);
          await (navigated ?? existing).focus();
          return;
        }
        await worker.clients.openWindow(target);
      }),
  );
}) as never);
