import { Navigate, Route, Routes,useLocation } from "react-router-dom";
import { workRequestKinds } from "@barrels/contracts";
import {PushNavigation} from "./PushNavigation";
import {allowedPushNotificationTarget} from "./push-payload";
import { AdminOrganizationPage } from "./AdminOrganizationPage";
import { AdminReportsPage } from "./AdminReportsPage";
import { AdminUsersPage } from "./AdminUsersPage";
import { AdminWorkspace } from "./AdminWorkspace";
import { AdminAiAnalyticsPage } from "./AdminAiAnalyticsPage";
import { AppShell } from "./AppShell";
import { useAuth } from "./auth";
import { CreateRequestPage } from "./CreateRequestPage";
import { HomePage } from "./HomePage";
import { LoginPage } from "./LoginPage";
import { CommunicationsPage } from "./communications/CommunicationsPage";
import { RequestsPage } from "./RequestsPage";
import { TasksPage } from "./TasksPage";
import { ManagerialWorkloadPage } from "./TaskAttention";
import { brand } from "./brand";
import { LoginBrand } from "./BrandIdentity";
import { ShareHandoff } from "./share-target/ShareHandoff";
import { ShareTargetPage, SignInToShare } from "./share-target/ShareTargetPage";
import { shareTargetPath } from "./share-target/protocol";

function SessionUnavailable(): React.JSX.Element {
  const auth = useAuth();
  const offline = typeof navigator !== "undefined" && !navigator.onLine;
  return (
    <main className="login-shell">
      <section className="login-card">
        <LoginBrand />
        <div className="login-content">
          <h1>Sesiunea nu poate fi verificată momentan</h1>
          <p className="muted">
            Conexiunea cu serviciul {brand.serviceName} nu este disponibilă momentan. Autentificarea nu a fost ștearsă. Încearcă din nou când conexiunea revine.
          </p>
          {offline ? <p className="error">Dispozitivul pare să fie offline.</p> : null}
          {auth.reason === "forbidden" ? (
            <p className="error">Serviciul nu a putut confirma accesul pentru această sesiune.</p>
          ) : null}
          <button
            className="primary"
            onClick={() => void auth.retrySessionVerification()}
            type="button"
          >
            Încearcă din nou
          </button>
        </div>
      </section>
    </main>
  );
}

function ExecutiveOnly({ children }: { children: React.JSX.Element }): React.JSX.Element {
  const auth = useAuth();
  return auth.principal?.roles.includes("EXECUTIVE_MANAGER") ? (
    children
  ) : (
    <Navigate replace to="/" />
  );
}

export function App({ guardNavigation = false }: { guardNavigation?: boolean } = {}): React.JSX.Element {
  const { principal, status } = useAuth();
  return <ShareHandoff>
    <PushNavigation protectAppRoutes={guardNavigation && status === "authenticated"}
      shareUserId={status === "authenticated" ? principal?.userId : undefined} />
    <ApplicationRoutes />
  </ShareHandoff>;
}
const authenticatedEntryPaths = ["/new", "/suggestions", "/communications", "/communications/new",
  ...workRequestKinds.map(kind => `/new?kind=${kind}`)];

function authenticatedEntry(value: unknown): string | null {
  if (typeof value === "string" && authenticatedEntryPaths.includes(value)) return value;
  return allowedPushNotificationTarget(value, window.location.origin);
}

function ApplicationRoutes():React.JSX.Element {
  const auth = useAuth();
  const route=useLocation();
  const destination = authenticatedEntry(route.pathname + route.search);

  if (auth.status === "checking") {
    return <main className="login-shell">Se verifică sesiunea…</main>;
  }

  if (auth.status === "temporarily_unavailable") return <SessionUnavailable />;

  if (auth.status === "unauthenticated") {
    if (route.pathname === shareTargetPath) return <SignInToShare />;
    return (
      <Routes>
        <Route element={<LoginPage />} path="/login" />
        <Route element={<Navigate replace to="/login" state={{destination}} />} path="*" />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route element={<Navigate replace to={authenticatedEntry(route.state?.destination) ?? "/"} />} path="/login" />
      <Route element={<AppShell />}>
        <Route element={<HomePage />} index />
        <Route element={<ShareTargetPage key={route.key} />} path={shareTargetPath} />
        <Route element={<Navigate replace to="/new?kind=SUGGESTION" />} path="suggestions" />
        <Route element={<CommunicationsPage/>} path="communications"/>
        <Route element={<CommunicationsPage create key="new-communication"/>} path="communications/new"/>
        <Route element={<CommunicationsPage/>} path="communications/:id"/>
        <Route element={<CreateRequestPage key={route.key} />} path="new" />
        <Route element={<RequestsPage />} path="requests" />
        <Route element={<RequestsPage inbox />} path="inbox" />
        <Route element={<TasksPage />} path="tasks" />
        <Route element={<ManagerialWorkloadPage />} path="workload" />
        <Route path="admin" element={<ExecutiveOnly><AdminWorkspace /></ExecutiveOnly>}>
          <Route path="ai-analytics" element={<AdminAiAnalyticsPage />} />
          <Route path="users" element={<AdminUsersPage />} />
          <Route path="locations" element={<AdminOrganizationPage group="locations" />} />
          <Route path="divisions" element={<AdminOrganizationPage group="divisions" />} />
          <Route path="organization" element={<Navigate replace
            to={new URLSearchParams(route.search).get("tab") === "divisions" ? "/admin/divisions" : "/admin/locations"}
            state={route.state} />} />
        </Route>
        <Route
          element={
            <ExecutiveOnly>
              <AdminReportsPage />
            </ExecutiveOnly>
          }
          path="admin/reports"
        />
      </Route>
      <Route element={<Navigate replace to="/" />} path="*" />
    </Routes>
  );
}
