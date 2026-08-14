import { type FormEvent, useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "./auth";

export function LoginPage(): React.JSX.Element {
  const auth = useAuth();
  const [method, setMethod] = useState<"EMAIL" | "PIN">("PIN");
  const [identifier, setIdentifier] = useState("staff.pub");
  const [secret, setSecret] = useState("2468");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  if (!auth.ready) return <main className="login-shell">Se verifică sesiunea…</main>;
  if (auth.token) return <Navigate replace to="/" />;

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setError("");
    setPending(true);
    try {
      await auth.login({ identifier, method, secret });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Autentificarea a eșuat.");
    } finally {
      setPending(false);
    }
  }

  function selectMethod(next: "EMAIL" | "PIN"): void {
    setMethod(next);
    setIdentifier(next === "PIN" ? "staff.pub" : "bogdan@barrels.local");
    setSecret(next === "PIN" ? "2468" : "BarrelsDemo2026!");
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

          <fieldset className="segmented">
            <legend className="sr-only">Metoda de autentificare</legend>
            <button
              className={method === "PIN" ? "active" : ""}
              onClick={() => selectMethod("PIN")}
              type="button"
            >
              Cod angajat + PIN
            </button>
            <button
              className={method === "EMAIL" ? "active" : ""}
              onClick={() => selectMethod("EMAIL")}
              type="button"
            >
              E-mail
            </button>
          </fieldset>

          <form onSubmit={(event) => void submit(event)}>
            <label>
              {method === "PIN" ? "Cod angajat" : "Adresă de e-mail"}
              <input onChange={(event) => setIdentifier(event.target.value)} value={identifier} />
            </label>
            <label>
              {method === "PIN" ? "PIN" : "Parolă demo"}
              <input
                onChange={(event) => setSecret(event.target.value)}
                type="password"
                value={secret}
              />
            </label>
            {error ? <p className="error">{error}</p> : null}
            <button className="primary" disabled={pending} type="submit">
              {pending ? "Se verifică…" : "Intră în aplicație"}
            </button>
          </form>
          <p className="demo-note">Conturile și parolele sunt exclusiv date demo locale.</p>
        </div>
      </section>
    </main>
  );
}
