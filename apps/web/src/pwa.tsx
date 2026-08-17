import { useEffect, useState, useSyncExternalStore } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

type PwaUpdateAction = () => Promise<void>;

let availablePwaUpdate: PwaUpdateAction | null = null;
const pwaUpdateListeners = new Set<() => void>();

export function getPwaUpdateAvailable(): PwaUpdateAction | null {
  return availablePwaUpdate;
}

export function setPwaUpdateAvailable(applyUpdate: PwaUpdateAction): void {
  availablePwaUpdate = applyUpdate;
  for (const listener of pwaUpdateListeners) listener();
}

export function clearPwaUpdateAvailable(): void {
  availablePwaUpdate = null;
  for (const listener of pwaUpdateListeners) listener();
}

function subscribeToPwaUpdate(listener: () => void): () => void {
  pwaUpdateListeners.add(listener);
  return () => pwaUpdateListeners.delete(listener);
}

export function isStandaloneMode(
  displayModeMatches =
    typeof window !== "undefined" && window.matchMedia("(display-mode: standalone)").matches,
  navigatorStandalone =
    typeof navigator !== "undefined" &&
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone),
): boolean {
  return displayModeMatches || navigatorStandalone;
}

export function shouldShowInstallButton(
  promptAvailable: boolean,
  standalone: boolean,
): boolean {
  return promptAvailable && !standalone;
}

export function InstallAppButton(): React.JSX.Element | null {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [standalone, setStandalone] = useState(() => isStandaloneMode());

  useEffect(() => {
    const displayMode = window.matchMedia("(display-mode: standalone)");
    const updateStandalone = (): void => setStandalone(isStandaloneMode());
    const capturePrompt = (event: Event): void => {
      event.preventDefault();
      if (!isStandaloneMode()) setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const markInstalled = (): void => {
      setDeferredPrompt(null);
      setStandalone(true);
    };

    window.addEventListener("beforeinstallprompt", capturePrompt);
    window.addEventListener("appinstalled", markInstalled);
    displayMode.addEventListener("change", updateStandalone);
    return () => {
      window.removeEventListener("beforeinstallprompt", capturePrompt);
      window.removeEventListener("appinstalled", markInstalled);
      displayMode.removeEventListener("change", updateStandalone);
    };
  }, []);

  if (!shouldShowInstallButton(Boolean(deferredPrompt), standalone)) return null;

  async function install(): Promise<void> {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    setDeferredPrompt(null);
  }

  return (
    <button className="secondary install-app-button" onClick={() => void install()} type="button">
      Instalează aplicația
    </button>
  );
}

export function PwaUpdateNotice(): React.JSX.Element | null {
  const applyUpdate = useSyncExternalStore(
    subscribeToPwaUpdate,
    getPwaUpdateAvailable,
    getPwaUpdateAvailable,
  );
  const [pending, setPending] = useState(false);

  if (!applyUpdate) return null;

  async function update(): Promise<void> {
    if (!applyUpdate) return;
    setPending(true);
    await applyUpdate();
  }

  return (
    <aside className="pwa-update-notice" aria-live="polite">
      <span>Este disponibilă o versiune nouă a aplicației.</span>
      <div className="action-row">
        <button className="primary compact" disabled={pending} onClick={() => void update()} type="button">
          Actualizează
        </button>
        <button className="secondary compact" disabled={pending} onClick={clearPwaUpdateAvailable} type="button">
          Mai târziu
        </button>
      </div>
    </aside>
  );
}
