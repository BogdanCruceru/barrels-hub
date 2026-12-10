import { createContext, useContext, useLayoutEffect, useRef, type ReactNode } from "react";
import {
  createPath, useInRouterContext, useLocation, useNavigate, useNavigationType, type Location, type Path,
} from "react-router-dom";
import { ChatIcon } from "./communications/ChatIcon";

export const appNavigationState = (location: Location) => ({ appNavigationFrom: location.key });

const PreviousLocation = createContext<Location | undefined>(undefined);
type BackEntry = { location: Location; scrollY: number };

export function AppBackNavigation({ children, manager }: { children: ReactNode; manager?: boolean }) {
  const location = useLocation();
  const action = useNavigationType();
  const current = useRef<Location>(location);
  const previous = useRef(new Map<string, BackEntry>());

  // Record only entries observed in this authenticated shell. A reload or direct
  // link starts with no trusted predecessor, even if the browser has a history.
  const from = action === "PUSH" && current.current.key !== location.key
    ? { location: current.current, scrollY: window.scrollY }
    : previous.current.get(action === "REPLACE" ? current.current.key : location.key);
  useLayoutEffect(() => {
    if (location.key === current.current.key) return;
    const leaving = previous.current.get(current.current.key);
    if (action === "REPLACE") previous.current.delete(current.current.key);
    if (from && !location.state?.notificationNavigation) previous.current.set(location.key, from);
    if (previous.current.size > 100) {
      const oldest = previous.current.keys().next().value;
      if (oldest) previous.current.delete(oldest);
    }
    current.current = location;
    if (action === "POP" && leaving?.location.key === location.key && leaving.scrollY > 0) {
      return restoreListScroll(location, leaving.scrollY);
    }
  }, [action, from, location]);

  return <PreviousLocation.Provider value={location.state?.notificationNavigation ||
    (!manager && from && pathname(from.location) === "/workload") ? undefined : from?.location}>
    {children}
  </PreviousLocation.Provider>;
}

const pathname = (path: Path): string => path.pathname.replace(/\/$/, "") || "/";
const query = (path: Path) => new URLSearchParams(path.search);
const adminSections = ["/admin/users", "/admin/locations", "/admin/divisions"];

function restoreListScroll(location: Location, top: number): (() => void) | undefined {
  const params = query(location);
  const content = document.querySelector(".app-shell > .content");
  if (!content || typeof ResizeObserver === "undefined" || params.has("taskId") || params.has("requestId") ||
      params.has("user") || params.has("item") ||
      !["/tasks", "/requests", "/inbox", "/workload", "/communications", ...adminSections].includes(pathname(location))) return;

  // The router restores scroll immediately. An asynchronous list may still be
  // too short, so allow one restoration after it has enough content.
  const interruptedBy = ["pointerdown", "wheel", "keydown"] as const;
  const stop = () => {
    for (const event of interruptedBy) window.removeEventListener(event, stop);
    window.clearTimeout(timeout);
    window.cancelAnimationFrame(frame);
    observer.disconnect();
  };
  const restore = () => {
    if (document.documentElement.scrollHeight - window.innerHeight < top - 1) return;
    window.scrollTo({ top, behavior: "instant" });
    stop();
  };
  const observer = new ResizeObserver(restore);
  observer.observe(content);
  for (const event of interruptedBy) window.addEventListener(event, stop, { passive: true });
  const timeout = window.setTimeout(stop, 4000);
  const frame = window.requestAnimationFrame(restore);
  return stop;
}

function withoutParams(path: Path, ...removed: string[]): string {
  const params = query(path);
  for (const name of removed) params.delete(name);
  return createPath({ pathname: path.pathname, search: params.toString() });
}

export function backDestination(location: Path, previous?: Path): string | -1 {
  const path = pathname(location);
  const before = previous ? pathname(previous) : "";
  const params = query(location);
  const old = previous ? query(previous) : new URLSearchParams();
  if (adminSections.includes(path)) {
    const detail = path === "/admin/users" ? "user" : "item";
    if (adminSections.includes(before) || before === "/admin/reports" || before === "/") return -1;
    return params.has(detail) ? withoutParams(location, detail) : "/";
  }
  if (path === "/tasks" && params.has("taskId")) {
    const conversation = params.get("conversation") === "1";
    if (
      ["/inbox", "/requests", "/workload", "/"].includes(before) ||
      (before === path && (!old.has("taskId") ||
        (conversation && old.get("taskId") === params.get("taskId") && !old.has("conversation"))))
    ) return -1;
    return conversation
      ? withoutParams(location, "conversation", "correctionVersion")
      : withoutParams(location, "taskId", "conversation", "correctionVersion", "followUpCreated");
  }
  if (path === "/requests" && params.has("requestId")) {
    if (before === "/inbox" || (before === path && !old.has("requestId"))) return -1;
    return withoutParams(location, "requestId", "created");
  }
  if (path === "/inbox" && (params.has("taskId") || params.has("requestId"))) {
    if (before === path && !old.has("taskId") && !old.has("requestId")) return -1;
    return withoutParams(location, "taskId", "requestId", "type");
  }
  if (path.startsWith("/communications/")) {
    if (before === "/communications") return -1;
    return params.get("archived") === "1" ? "/communications?archived=1" : "/communications";
  }
  if (path === "/communications") {
    if (params.get("archived") === "1") {
      return before === path && old.get("archived") !== "1" ? -1 : "/communications";
    }
    return before === "/" || before === "/inbox" ? -1 : "/";
  }
  if ((path === "/admin/organization" && params.get("tab") === "divisions") ||
      (path === "/admin/reports" && params.get("tab") === "requests")) {
    return before === path && !old.has("tab") ? -1 : withoutParams(location, "tab");
  }
  return before === "/" ? -1 : "/";
}

export function useAppBack() {
  const location = useLocation();
  const previous = useContext(PreviousLocation);
  const navigate = useNavigate();
  return () => {
    const destination = backDestination(location, previous);
    if (destination === -1) void navigate(-1);
    else void navigate(destination, { replace: true, state: appNavigationState(location) });
  };
}

export function BackButton() {
  return useInRouterContext() ? <RouteBackButton /> : null;
}

function RouteBackButton() {
  const onBack = useAppBack();
  return <button aria-label="Înapoi" className="app-back-button" type="button" onClick={onBack}>
    <ChatIcon name="back" />
  </button>;
}
