import type { LoginInput } from "@barrels/contracts";
import { type FormEvent, useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "./auth";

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

  return (
    <main className="login-shell">
      <section className="login-card">
        <div className="login-brand">
          <img className="login-logo" src="/barrels-logo-white.png" alt="Barrels Pub" />
          <p>OPERATIONS HUB</p>
        </div>

        <div className="login-content">
          <h1>Barrels Hub</h1>
          <p className="muted">Taskuri, cereri și decizii într-un singur loc.</p>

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
}
