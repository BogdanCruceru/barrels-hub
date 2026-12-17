import { useContext } from "react";
import { ModeContext } from "./ThemeProvider";

export function ThemeSwitch() {
  const {mode, toggle} = useContext(ModeContext);
  const light = mode === "light";
  return <button type="button" className="rt-switch" title="Schimbă tema"
    aria-label="Tema Light" aria-pressed={light} onClick={toggle}>
    <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      {light ? <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/></> :
        <path d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z"/>}
    </svg><span>{light ? "Light" : "Dark"}</span>
  </button>;
}
