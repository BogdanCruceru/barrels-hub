import { clientsClaim } from "workbox-core";
import { cleanupOutdatedCaches, precacheAndRoute } from "workbox-precaching";

self.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(
  self.__WB_MANIFEST.filter((entry) => {
    const url = typeof entry === "string" ? entry : entry.url;
    return !url.endsWith(".html");
  }),
);

self.addEventListener("push", (event) => {
  const fallback = {
    body: "Ai o notificare nouă. Deschide Barrels Hub pentru detalii.",
    tag: "barrels-hub-notifications",
    title: "Barrels Hub",
    url: "/inbox",
  };
  let payload = fallback;
  try {
    payload = { ...fallback, ...event.data?.json() };
  } catch {
    // The fallback is shown when a push provider sends an empty or malformed payload.
  }
  const updateBadge = self.navigator.setAppBadge
    ? self.navigator.setAppBadge(1).catch(() => undefined)
    : Promise.resolve();
  event.waitUntil(
    Promise.all([
      updateBadge,
      self.registration.showNotification(payload.title, {
        badge: "/pwa-badge-96x96.png",
        body: payload.body,
        data: { url: payload.url },
        icon: "/pwa-512x512.png",
        silent: false,
        tag: payload.tag,
        vibrate: [100, 70, 100],
      }),
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = new URL(event.notification.data?.url ?? "/inbox", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ includeUncontrolled: true, type: "window" }).then((windows) => {
      const matchingWindow = windows.find((client) => client.url.startsWith(self.location.origin));
      return matchingWindow
        ? matchingWindow.navigate(targetUrl).then(() => matchingWindow.focus())
        : self.clients.openWindow(targetUrl);
    }),
  );
});
