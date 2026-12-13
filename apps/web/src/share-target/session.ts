import { readShareOwner, updateShareOwner, type ShareOwner } from "./inbox";

const shareSessionEvent = "barrels:share-session";

export function observeShareOwner() {
  return readShareOwner().then(owner => owner ?? null, () => undefined);
}

export async function syncShareOwner(userId: string | null, expected?: ShareOwner | null): Promise<ShareOwner | undefined> {
  try {
    const state = await updateShareOwner(userId, expected);
    if (state.changed) {
      window.dispatchEvent(new Event(shareSessionEvent));
      if (typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel(shareSessionEvent);
        channel.postMessage(null);
        channel.close();
      }
    }
    return state.owner;
  } catch {
    // Intake is unavailable. The normal session and manual picker still work.
  }
}

export function listenToShareOwner(listener: () => void) {
  const channel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel(shareSessionEvent);
  channel?.addEventListener("message", listener);
  window.addEventListener(shareSessionEvent, listener);
  window.addEventListener("focus", listener);
  return () => {
    channel?.close();
    window.removeEventListener(shareSessionEvent, listener);
    window.removeEventListener("focus", listener);
  };
}
