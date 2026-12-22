import { lazy, Suspense } from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { LoaderCircle } from "lucide-react";
import AuthPage from "./components/account/auth-page";
import { useAuth } from "./components/account/auth-context";
import { Button } from "./components/ui/button";
import { useUiPreferences } from "./components/ui/ui-preferences";

const DashboardLayout = lazy(() => import("./components/dashboard-page/dashboard-layout"));
const DashboardHome = lazy(() => import("./components/dashboard-page/dashboard-home"));
const ManuelTest = lazy(() => import("./components/dashboard-page/manuelTest"));
const RecordWindows = lazy(() => import("./components/dashboard-page/recordWindows"));
const RunTestPage = lazy(() => import("./components/dashboard-page/run-test-page"));
const Documentation = lazy(() => import("./components/dashboard-page/documentation"));
const AllTestResults = lazy(() => import("./components/dashboard-page/allTestResults"));
const TestMediaArchive = lazy(() => import("./components/dashboard-page/test-media-archive"));
const ProfilePage = lazy(() => import("./components/account/profile-page"));
const ConnectionsPage = lazy(() => import("./components/account/connections-page"));
const TestsPage = lazy(() => import("./components/dashboard-page/tests-page"));
const BackendTestsPage = lazy(() => import("./components/backend/backend-tests-page"));
const BackendEditorPage = lazy(() => import("./components/backend/backend-editor-page"));
const EnvironmentsPage = lazy(() => import("./components/backend/environments-page"));
const AdminDashboard = lazy(() => import("./components/account/admin-dashboard"));

/** Everything behind this route needs a session; the invite code survives the redirect. */
function RequireSession() {
  const { status } = useAuth();
  const location = useLocation();
  if (status !== "signed-in") return <Navigate to={`/login${location.search}`} replace />;
  return <Outlet />;
}

export default function App() {
  const { status, retrySession } = useAuth();
  const { language, t } = useUiPreferences();
  if (status === "loading") {
    return <div className="app-loading" role="status"><LoaderCircle aria-hidden="true" className="spin" size={22} /> {language === "en" ? "Checking session…" : "Oturum doğrulanıyor…"}</div>;
  }
  if (status === "unavailable") {
    return <div className="app-loading">
      <span role="alert">{language === "en" ? "Could not verify your session." : "Oturum doğrulanamadı."}</span>
      <Button onClick={retrySession}>{language === "en" ? "Try again" : "Tekrar dene"}</Button>
    </div>;
  }
  return (
    <Routes>
      <Route path="login" element={<AuthPage mode="login" />} />
      <Route path="register" element={<AuthPage mode="register" />} />
      <Route element={<RequireSession />}>
        <Route element={
          <Suspense fallback={<div className="app-loading" role="status">{t("Yükleniyor…")}</div>}>
            <DashboardLayout />
          </Suspense>
        }>
          <Route index element={<DashboardHome />} />
          <Route path="admin" element={<AdminDashboard />} />
          {/* Distinct keys: switching between these must not reuse one page's state. */}
          <Route path="manuel" element={<ManuelTest key="new" />} />
          <Route path="edit-test" element={<ManuelTest key="edit" editMode />} />
          <Route path="record" element={<RecordWindows />} />
          <Route path="tests" element={<TestsPage />} />
          <Route path="run" element={<RunTestPage />} />
          <Route path="all-results" element={<AllTestResults />} />
          <Route path="test-media" element={<TestMediaArchive />} />
          <Route path="backend" element={<BackendTestsPage />} />
          <Route path="backend/edit" element={<BackendEditorPage />} />
          <Route path="backend/environments" element={<EnvironmentsPage />} />
          <Route path="guide" element={<Documentation />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="connections" element={<ConnectionsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Route>
    </Routes>
  );
}
