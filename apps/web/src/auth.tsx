import type { AuthPrincipal, LoginInput } from "@barrels/contracts";
import {
  createContext,
  type PropsWithChildren,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { getMe, login as apiLogin, unauthorizedEvent } from "./api";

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

  useEffect(() => {
    function clearExpiredSession(): void {
      localStorage.removeItem(tokenKey);
      localStorage.removeItem(principalKey);
      setPrincipal(null);
      setToken(null);
    }

    window.addEventListener(unauthorizedEvent, clearExpiredSession);

    if (token) {
      void getMe(token)
        .then((currentPrincipal) => {
          localStorage.setItem(principalKey, JSON.stringify(currentPrincipal));
          setPrincipal(currentPrincipal);
        })
        .catch(() => {
          // Răspunsurile 401 sunt tratate central prin unauthorizedEvent.
        });
    }

    return () => window.removeEventListener(unauthorizedEvent, clearExpiredSession);
  }, [token]);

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
