import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getReleaseCompatibility, subscribeReleaseCompatibility } from "./api";
import { assertPwaUpdateSafe, PwaUpdateBlocked } from "./pwa-update-safety";
import { withSafePwaUpdate } from "./reassignment-recovery-store";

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
  const [error, setError] = useState("");
  const [prepared, setPrepared] = useState(false);
  const running = useRef(false);
  const currentUpdate = useRef(applyUpdate);
  currentUpdate.current = applyUpdate;
  useEffect(() => { setPrepared(false); setError(""); }, [applyUpdate]);

  if (!applyUpdate) return null;

  async function update(): Promise<void> {
    if (!applyUpdate || running.current || prepared) return;
    running.current = true;
    setPending(true); setError("");
    try {
      assertPwaUpdateSafe();
      await withSafePwaUpdate(async () => { assertPwaUpdateSafe(); await applyUpdate(); });
      if (currentUpdate.current === applyUpdate) setPrepared(true);
    } catch (reason) { setError(reason instanceof PwaUpdateBlocked ? reason.message :
      "Actualizarea nu este confirmată. Verifică operațiunile neconfirmate și conexiunea, apoi reîncearcă. Datele păstrate nu au fost șterse."); }
    finally { running.current = false; setPending(false); }
  }

  return (
    <aside className="pwa-update-notice" aria-live="polite">
      <span>{prepared ? "Actualizarea este pregătită." : "Este disponibilă o versiune nouă a aplicației."}</span>
      {error ? <p role="alert">{error}</p> : null}
      {prepared ? <p role="status">Salvează lucrul din toate ferestrele, verifică operațiunile neconfirmate, apoi închide și redeschide aplicația.</p> : null}
      <div className="action-row">
        {!prepared ? <button className="primary compact" disabled={pending} onClick={() => void update()} type="button">
          {pending ? "Se pregătește…" : "Actualizează"}
        </button> : null}
        <button className="secondary compact" disabled={pending} onClick={clearPwaUpdateAvailable} type="button">
          {prepared ? "Închide mesajul" : "Mai târziu"}
        </button>
      </div>
    </aside>
  );
}
