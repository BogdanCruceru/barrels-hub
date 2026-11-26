import { useEffect, useState, useSyncExternalStore } from "react";
import { getReleaseCompatibility, subscribeReleaseCompatibility } from "./api";
import { getUpdateMessage, subscribeUpdateMessage } from "./pwa-updates";

export function ReleaseSafetyNotice(): React.JSX.Element | null {
  const status=useSyncExternalStore(subscribeReleaseCompatibility,getReleaseCompatibility,getReleaseCompatibility);
  if(status==="ready" || status==="checking") return null;
  return <aside className="release-safety-notice" role="status">{status === "maintenance"
    ? "Serviciul este temporar indisponibil."
    : status === "incompatible" ? "Aplicația și serverul trebuie actualizate."
    : "Conexiunea nu este disponibilă."} Reatribuirile noi sunt oprite temporar.</aside>;
}

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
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
  const message = useSyncExternalStore(subscribeUpdateMessage, getUpdateMessage, () => "");
  return message ? <aside className="pwa-update-notice" role="status">{message}</aside> : null;
}
