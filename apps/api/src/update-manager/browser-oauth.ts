import { createLocalOAuthSession } from "./railway-oauth-local";
import { createRailwayOAuthTransport } from "./railway-oauth-transport";
import type { BrowserOAuthHooks } from "./local-status-server";

const CLIENT_ID = "rlwy_oaci_1Ctdu75q041U6rBfUOjuoPnr";
type Session = ReturnType<typeof createLocalOAuthSession>;

/** No deployment queries or observations are exposed in this step. */
export function createBrowserOAuth(factory: (valid: () => boolean) => Session = valid => createLocalOAuthSession(CLIENT_ID, createRailwayOAuthTransport(), Date.now, undefined, valid)): BrowserOAuthHooks {
  let current: Session | undefined;
  let completed = false;
  let generation = 0;
  const close = () => { generation++; const old = current; current = undefined; completed = false; if (old) void old.close(); };
  return {
    close,
    async begin(valid) {
      if (current && completed && !current.isAuthenticated()) close();
      if (current || !valid()) throw new Error("OAUTH_UNAVAILABLE");
      const seq = ++generation;
      const candidate = factory(valid);
      current = candidate;
      try {
        const flow = await candidate.begin();
        if (seq !== generation || !valid()) throw new Error("OAUTH_UNAVAILABLE");
        void flow.completed.then(ok => { if (current !== candidate) return; if (!ok || !valid()) close(); else completed = true; }).catch(() => { if (current === candidate) close(); });
        return flow.authorizationUrl;
      } catch { if (current === candidate) close(); else void candidate.close(); throw new Error("OAUTH_UNAVAILABLE"); }
    },
  };
}
