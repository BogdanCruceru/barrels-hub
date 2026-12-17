import type { LoginInput } from "@barrels/contracts";
import { commercial } from "./commercial/entry";
import { brand } from "./brand";
import { LoginBrand } from "./BrandIdentity";
import { type FormEvent, useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "./auth";
import { prepareCommunicationAudio } from "./communications/communication-tone";

export const emptyLoginCredentials: LoginInput = { pin: "", username: "" };

export const loginFieldCopy = {
  pinLabel: "PIN",
  submitLabel: "Intră în aplicație",
  usernameLabel: "Nume utilizator",
} as const;

export const loginPinConstraints = {
  inputMode: "numeric",
  maxLength: 4,
  minLength: 4,
  pattern: "[0-9]{4}",
} as const;

interface LoginFormProps {
  error: string;
  onPinChange(value: string): void;
  onSubmit(event: FormEvent): void;
  onUsernameChange(value: string): void;
  pending: boolean;
  pin: string;
  username: string;
}

export function LoginForm({
  error,
  onPinChange,
  onSubmit,
  onUsernameChange,
  pending,
  pin,
  username,
}: LoginFormProps): React.JSX.Element {
  return (
    <form onSubmit={onSubmit}>
      <label>
        {loginFieldCopy.usernameLabel}
        <input
          autoComplete="username"
          onChange={(event) => onUsernameChange(event.target.value)}
          required
          value={username}
        />
      </label>
      <label>
        {loginFieldCopy.pinLabel}
        <input
          autoComplete="current-password"
          inputMode={loginPinConstraints.inputMode}
          maxLength={loginPinConstraints.maxLength}
          minLength={loginPinConstraints.minLength}
          onChange={(event) => onPinChange(event.target.value)}
          pattern={loginPinConstraints.pattern}
          required
          type="password"
          value={pin}
        />
      </label>
      {error ? <p className="error">{error}</p> : null}
      <button className="primary" disabled={pending} type="submit">
        {pending ? "Se verifică…" : loginFieldCopy.submitLabel}
      </button>
    </form>
  );
}

export function LoginPage(): React.JSX.Element {
  const auth = useAuth();
  const [username, setUsername] = useState(emptyLoginCredentials.username);
  const [pin, setPin] = useState(emptyLoginCredentials.pin);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  if (!auth.ready) return <main className="login-shell">Se verifică sesiunea…</main>;
  if (auth.token) return <Navigate replace to="/" />;

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    // Use the login gesture before the asynchronous request and the transition to Home.
    void prepareCommunicationAudio();
    setError("");
    setPending(true);
    try {
      await auth.login({ pin, username: username.trim().toLowerCase() });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Autentificarea a eșuat.");
    } finally {
      setPending(false);
    }
  }

  const cplus = brand.id === "report-track" && commercial;
  const login = (
    <main className="login-shell">
      {cplus && <commercial.LoginArt/>}
      <section className="login-card">
        <LoginBrand />

        <div className="login-content" data-pwa-clean-login>
          <h1>{cplus ? "Autentificare" : brand.productName}</h1>
          <p className="muted">{brand.loginSupportingCopy}</p>

          <LoginForm
            error={error}
            onPinChange={setPin}
            onSubmit={(event) => void submit(event)}
            onUsernameChange={setUsername}
            pending={pending}
            pin={pin}
            username={username}
          />
        </div>
      </section>
    </main>
  );
  if (!cplus) return login;
  return <div className="rt-auth">
    <header className="rt-header">
      <div className="rt-word"><commercial.Identity className="rt-login-mark"/><span>Report <em>&amp;</em> Track</span></div>
      <commercial.ThemeSwitch/>
    </header>
    {login}
  </div>;
}
