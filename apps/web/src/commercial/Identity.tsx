import { useContext } from "react";
import { ModeContext } from "./ThemeProvider";
import { brand } from "../brand";

export function Identity({className}: {className: string}) {
  const { mode } = useContext(ModeContext);
  return <img className={className} width={40} height={40}
    src={mode === "light" ? "/branding/report-track/cplus/reper-light.svg" : brand.logo.src} alt={brand.logo.alt} />;
}
