import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { readShareOwner, type SharedBatch } from "./inbox";
import { shareResultRoute } from "./protocol";
import { listenToShareOwner } from "./session";

type Handoff = Pick<SharedBatch, "id" | "owner" | "files"> & { destination: string };
const ShareContext = createContext<{
  files?: readonly File[];
  openDestination(batch: SharedBatch, files: File[], destination: string): void;
} | null>(null);

export function ShareHandoff({ children }: PropsWithChildren) {
  const { principal } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [handoff, setHandoff] = useState<Handoff>();
  const seen = useRef<Pick<Handoff, "id" | "destination">>(undefined);
  const receipt: unknown = location.state?.shareImport;
  const destination = location.pathname + location.search;
  const active = receipt === handoff?.id && handoff?.destination === destination;
  const owned = active && handoff?.owner.userId === principal?.userId;
  const missing = typeof receipt === "string" && !handoff &&
    (seen.current?.id !== receipt || seen.current.destination === destination);
  const unavailable = !!principal && (missing || (active && !owned));

  useEffect(() => {
    if (active && handoff) seen.current = { id: handoff.id, destination: handoff.destination };
    else if (handoff && seen.current?.id === handoff.id) setHandoff(undefined);
  }, [active, handoff]);

  useEffect(() => {
    if (!active || !handoff) return;
    let live = true;
    const verify = () => {
      void readShareOwner().then(owner => {
        if (live && owner?.epoch !== handoff.owner.epoch) setHandoff(undefined);
      }, () => { if (live) setHandoff(undefined); });
    };
    const cleanup = listenToShareOwner(verify);
    verify();
    return () => { live = false; cleanup(); };
  }, [active, handoff]);

  useEffect(() => {
    if (unavailable) {
      void navigate(shareResultRoute({ error: "unavailable" }), { replace: true });
    }
  }, [navigate, unavailable]);

  // Unmount the imported editor on a session change, including in another tab.
  if (unavailable) return null;

  return <ShareContext.Provider value={{
    files: owned ? handoff?.files : undefined,
    openDestination(batch, files, destination) {
      setHandoff({ id: batch.id, owner: batch.owner, files, destination });
      void navigate(destination, { replace: true, state: { shareImport: batch.id } });
    },
  }}>{children}</ShareContext.Provider>;
}

export const useShareHandoff = () => useContext(ShareContext);
