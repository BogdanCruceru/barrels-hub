import { Navigate, Route, Routes } from "react-router-dom";
import { AdminUsersPage } from "./AdminUsersPage";
import { AppShell } from "./AppShell";
import { useAuth } from "./auth";
import { CreateRequestPage } from "./CreateRequestPage";
import { HomePage } from "./HomePage";
import { LoginPage } from "./LoginPage";
import { RequestsPage } from "./RequestsPage";
import { TasksPage } from "./TasksPage";

function ProtectedShell(): React.JSX.Element {
  const auth = useAuth();
  if (!auth.ready) return <main className="content">Se verifică sesiunea…</main>;
  return auth.token ? <AppShell /> : <Navigate replace to="/login" />;
}

function ExecutiveOnly({ children }: { children: React.JSX.Element }): React.JSX.Element {
  const auth = useAuth();
  return auth.principal?.roles.includes("EXECUTIVE_MANAGER") ? (
    children
  ) : (
    <Navigate replace to="/" />
  );
}

export function App(): React.JSX.Element {
  return (
    <Routes>
      <Route element={<LoginPage />} path="/login" />
      <Route element={<ProtectedShell />}>
        <Route element={<HomePage />} index />
        <Route element={<CreateRequestPage />} path="new" />
        <Route element={<RequestsPage />} path="requests" />
        <Route element={<RequestsPage inbox />} path="inbox" />
        <Route element={<TasksPage />} path="tasks" />
        <Route
          element={
            <ExecutiveOnly>
              <AdminUsersPage />
            </ExecutiveOnly>
          }
          path="admin/users"
        />
      </Route>
    </Routes>
  );
}
