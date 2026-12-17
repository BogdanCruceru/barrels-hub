import { theme, type ThemeConfig } from "antd";

export type Mode = "light" | "dark";
export const preference = "report-track.theme.v1";

export function applyMode(mode: Mode) {
  document.documentElement.dataset.rtTheme = mode;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", mode === "light" ? "#eaf1f1" : "#0e121b");
  try { localStorage.setItem(preference, mode); } catch { /* Keep the choice in this tab. */ }
}

export function antTheme(mode: Mode): ThemeConfig {
  const light = mode === "light";
  const primary = light ? "#006354" : "#7deed2";
  const onPrimary = light ? "#ffffff" : "#0b2625";
  return {
    algorithm: light ? theme.defaultAlgorithm : theme.darkAlgorithm,
    token: {
      colorPrimary: primary, colorInfo: primary, colorLink: primary,
      colorText: light ? "#112933" : "#e6edf5", colorTextSecondary: light ? "#465f69" : "#a9bacb",
      colorTextPlaceholder: light ? "#465f69" : "#a9bacb",
      colorBgContainer: light ? "#ffffff" : "#101923", colorBgElevated: light ? "#fcfefe" : "#172533",
      colorBgLayout: light ? "#eaf1f1" : "#0e121b", colorBorder: light ? "#657e81" : "#6d8592",
      colorError: light ? "#9f3044" : "#ffabae", colorWarning: light ? "#894506" : "#ffd093",
      colorSuccess: light ? "#006553" : "#7deed2",
      borderRadius: 10, controlHeight: 44, fontSize: 16, fontFamily: '"Segoe UI Variable Text","Segoe UI",sans-serif',
    },
    components: {
      Button: { primaryColor: onPrimary, colorPrimary: primary, primaryShadow: "none",
        colorPrimaryHover: light ? "#00483f" : "#a2ffe8", colorPrimaryActive: light ? "#00483f" : "#68d7bd" },
      Select: { optionSelectedBg: light ? "#d7f3eb" : "#143538" },
    },
  };
}
