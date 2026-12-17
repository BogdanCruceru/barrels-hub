import { CommandHome, OperationsAside } from "./CommandHome";
import { CommercialShell } from "./CommercialShell";
import { ThemeProvider } from "./ThemeProvider";
import { ThemeSwitch } from "./ThemeSwitch";
import { Identity, LoginArt } from "./Identity";
import "./tokens.css";
import "./access.css";
import "./admin.css";
import "./assistant.css";
import "./communications.css";
import "./operations.css";

export const commercial = { OperationsAside, CommandHome, CommercialShell, ThemeProvider, ThemeSwitch, Identity, LoginArt };
