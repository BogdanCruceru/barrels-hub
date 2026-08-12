interface BadgeNavigator {
  clearAppBadge?: () => Promise<void>;
  setAppBadge?: (contents?: number) => Promise<void>;
}

let audioContext: AudioContext | undefined;

function getAudioContext(): AudioContext | undefined {
  if (typeof window === "undefined") return undefined;
  const AudioContextConstructor = window.AudioContext;
  if (!AudioContextConstructor) return undefined;
  audioContext ??= new AudioContextConstructor();
  return audioContext;
}

export function canRequestNotifications(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

export function getNotificationPermission(): NotificationPermission | "unsupported" {
  return canRequestNotifications() ? Notification.permission : "unsupported";
}

export async function requestNotificationPermission(): Promise<NotificationPermission | "unsupported"> {
  const context = getAudioContext();
  if (context?.state === "suspended") await context.resume();
  if (!canRequestNotifications()) return "unsupported";
  return Notification.requestPermission();
}

export async function updateAppBadge(unread: number): Promise<void> {
  const badgeNavigator = navigator as BadgeNavigator;
  if (unread > 0) {
    await badgeNavigator.setAppBadge?.(unread);
  } else {
    await badgeNavigator.clearAppBadge?.();
  }
  document.title = unread > 0 ? `(${unread}) Barrels Hub` : "Barrels Hub";
}

function playNotificationSound(): void {
  const context = getAudioContext();
  if (!context || context.state !== "running") return;

  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(880, context.currentTime);
  oscillator.frequency.setValueAtTime(1175, context.currentTime + 0.11);
  gain.gain.setValueAtTime(0.0001, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.12, context.currentTime + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.25);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start();
  oscillator.stop(context.currentTime + 0.27);
}

export async function notifyAboutNewItems(newItems: number, unread: number): Promise<void> {
  playNotificationSound();
  if (!canRequestNotifications() || Notification.permission !== "granted") return;

  const body =
    newItems === 1
      ? `Ai o notificare nouă. ${unread} necitită în total.`
      : `Ai ${newItems} notificări noi. ${unread} necitite în total.`;
  const options: NotificationOptions = {
    badge: "/pwa-badge-96x96.png",
    body,
    icon: "/pwa-512x512.png",
    tag: "barrels-hub-notifications",
  };

  try {
    const registration = await navigator.serviceWorker?.ready;
    if (registration) {
      await registration.showNotification("Barrels Hub", options);
    } else {
      new Notification("Barrels Hub", options);
    }
  } catch {
    // Some browsers only support in-page alerts; the visible Inbox badge remains available.
  }
}
