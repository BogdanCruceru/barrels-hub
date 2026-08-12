import type { AuthPrincipal, LoginInput } from "@barrels/contracts";
import { createContext, type PropsWithChildren, useContext, useMemo, useState } from "react";
import { login as apiLogin } from "./api";

interface AuthContextValue {
  login(input: LoginInput): Promise<void>;
  logout(): void;
  principal: AuthPrincipal | null;
  token: string | null;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const tokenKey = "barrels.accessToken";
const principalKey = "barrels.principal";

export function AuthProvider({ children }: PropsWithChildren): React.JSX.Element {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(tokenKey));
  const [principal, setPrincipal] = useState<AuthPrincipal | null>(() => {
    const stored = localStorage.getItem(principalKey);
    return stored ? (JSON.parse(stored) as AuthPrincipal) : null;
  });

  const value = useMemo<AuthContextValue>(
    () => ({
      async login(input) {
        const result = await apiLogin(input);
        localStorage.setItem(tokenKey, result.accessToken);
        localStorage.setItem(principalKey, JSON.stringify(result.principal));
        setPrincipal(result.principal);
        setToken(result.accessToken);
      },
      logout() {
        localStorage.removeItem(tokenKey);
        localStorage.removeItem(principalKey);
        setPrincipal(null);
        setToken(null);
      },
      principal,
      token,
    }),
    [principal, token],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("AuthProvider lipsește.");
  return context;
}
