import { createContext, useMemo, useState, type ReactNode } from "react";
import { ConfigProvider } from "antd";
import { antTheme, applyMode, type Mode } from "./theme";

export const ModeContext = createContext<{mode: Mode; toggle(): void}>({mode:"dark", toggle() {}});
export function ThemeProvider({children}: {children: ReactNode}) {
  const [mode, setMode] = useState<Mode>(() => document.documentElement.dataset.rtTheme === "light" ? "light" : "dark");
  const config = useMemo(() => antTheme(mode), [mode]);
  const value = useMemo(() => ({
    mode,
    toggle() {
      const next = mode === "light" ? "dark" : "light";
      applyMode(next);
      setMode(next);
    },
  }), [mode]);
  return <ModeContext.Provider value={value}><ConfigProvider theme={config}>{children}</ConfigProvider></ModeContext.Provider>;
}
