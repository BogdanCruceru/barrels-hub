import { useEffect, useState, useSyncExternalStore } from "react";
import { brand } from "./brand";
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

// Capture the single-use browser event even while Home is not mounted (for example, at login).
type InstallState = BeforeInstallPromptEvent | "prompting" | "installed" | null;
let installState: InstallState = null;
const installListeners = new Set<() => void>();

function publishInstallState(next: InstallState): void {
  installState = next;
  for (const notify of installListeners) notify();
}

function subscribeInstall(listener: () => void): () => void {
  installListeners.add(listener);
  return () => { installListeners.delete(listener); };
}

export function listenForAppInstallation(): () => void {
  const capturePrompt = (event: Event): void => {
    event.preventDefault();
    publishInstallState(event as BeforeInstallPromptEvent);
  };
  const installed = (): void => publishInstallState("installed");
  window.addEventListener("beforeinstallprompt", capturePrompt);
  window.addEventListener("appinstalled", installed);
  return () => {
    window.removeEventListener("beforeinstallprompt", capturePrompt);
    window.removeEventListener("appinstalled", installed);
    publishInstallState(null);
  };
}

export function installInstructions({userAgent, platform, maxTouchPoints}: Pick<Navigator, "userAgent" | "platform" | "maxTouchPoints">): string {
  const ios = /iPhone|iPad|iPod/.test(userAgent) || (platform === "MacIntel" && maxTouchPoints > 1);
  const safari = /Version\/.+Safari\//.test(userAgent) && !/Chrome|Chromium|CriOS|FxiOS|Edg|OPR/.test(userAgent);
  if (ios) {
    const steps = "Deschide meniul de partajare și alege „Adăugați la ecranul principal”. Dacă apare „Deschidere ca aplicație web”, activeaz-o. Atinge „Adăugați”.";
    return safari ? steps : steps + " Dacă opțiunea lipsește, deschide pagina în Safari.";
  }
  if (/Android/.test(userAgent)) {
    return "În meniul browserului (⋮), caută opțiunea de instalare sau de adăugare pe ecranul de pornire. În Chrome, alege „Instalează și creează o comandă rapidă” → „Instalează”, dacă apare.";
  }
  if (safari && /Macintosh/.test(userAgent)) {
    return "În Safari pe macOS Sonoma 14 sau mai nou, deschide Fișier → Adaugă în Dock, apoi alege „Adaugă”.";
  }
  if (/Edg\//.test(userAgent)) {
    return "În meniul Edge (…), deschide Mai multe instrumente → Aplicații și alege instalarea acestui site ca aplicație.";
  }
  if (/Chrome\/|Chromium\//.test(userAgent) && !/OPR\//.test(userAgent)) {
    return "În meniul Chrome (⋮), alege „Salvează și trimite” → „Instalează pagina ca aplicație”.";
  }
  return "Caută opțiunea de instalare în meniul browserului. Dacă lipsește, deschide această pagină în Chrome sau Edge.";
}

export function InstallAppButton(): React.JSX.Element | null {
  const state = useSyncExternalStore(subscribeInstall, () => installState, () => null);
  const [standalone, setStandalone] = useState(() => isStandaloneMode());
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    const displayMode = window.matchMedia("(display-mode: standalone)");
    const update = (): void => setStandalone(isStandaloneMode());
    displayMode.addEventListener("change", update);
    update();
    return () => displayMode.removeEventListener("change", update);
  }, []);

  if (standalone || state === "installed") return null;

  async function install(): Promise<void> {
    const prompt = installState;
    if (prompt === "prompting" || prompt === "installed") return;
    if (!prompt) {
      setShowHelp(open => !open);
      return;
    }
    setShowHelp(false);
    publishInstallState("prompting");
    try {
      await prompt.prompt();
      await prompt.userChoice;
    } catch {
      setShowHelp(true);
    } finally {
      if (installState === "prompting") publishInstallState(null);
    }
  }

  return (
    <>
      <button
        aria-expanded={state === null ? showHelp : undefined}
        className="secondary install-app-button"
        disabled={state === "prompting"}
        onClick={() => void install()}
        type="button"
      >
        Instalează aplicația
      </button>
      {showHelp && state === null ? (
        <p className="install-app-help"><strong>{brand.productName}</strong> · {installInstructions(navigator)}</p>
      ) : null}
    </>
  );
}

export function PwaUpdateNotice(): React.JSX.Element | null {
  const message = useSyncExternalStore(subscribeUpdateMessage, getUpdateMessage, () => "");
  return message ? <aside className="pwa-update-notice" role="status">{message}</aside> : null;
}
