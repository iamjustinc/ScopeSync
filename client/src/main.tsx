import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import '@fontsource-variable/inter/opsz.css';
import './styles.css';
import { AuthProvider, useAuth } from './auth';
import { Shell } from './layout';
import { Loading, ToastProvider } from './ui';
import { LoginPage } from './pages/Login';
import { ProjectsPage } from './pages/Projects';
import { CreateProjectPage } from './pages/CreateProject';
import { DashboardPage } from './pages/Dashboard';
import { ScopePage } from './pages/Scope';
import { RequirementsPage } from './pages/Requirements';
import { RequirementDetailPage } from './pages/RequirementDetail';
import { SubmitRequestPage } from './pages/SubmitRequest';
import { RequestsPage } from './pages/Requests';
import { RequestDetailPage } from './pages/RequestDetail';
import { DecisionPage } from './pages/Decision';
import { ApprovalsPage, ApprovalDetailPage } from './pages/Approvals';
import { IssuesWorkPage } from './pages/IssuesWork';
import { TeamPage } from './pages/Team';
import { ReportPage } from './pages/Report';
import { ActivityPage } from './pages/Activity';

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  return <>{children}</>;
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <RequireAuth>
            <Shell />
          </RequireAuth>
        }
      >
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/projects/new" element={<CreateProjectPage />} />
      </Route>
      <Route
        path="/p/:projectCode"
        element={
          <RequireAuth>
            <Shell />
          </RequireAuth>
        }
      >
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="scope" element={<ScopePage />} />
        <Route path="requirements" element={<RequirementsPage />} />
        <Route path="requirements/:key" element={<RequirementDetailPage />} />
        <Route path="requests" element={<RequestsPage />} />
        <Route path="requests/new" element={<SubmitRequestPage />} />
        <Route path="requests/:key" element={<RequestDetailPage />} />
        <Route path="requests/:key/decision" element={<DecisionPage />} />
        <Route path="approvals" element={<ApprovalsPage />} />
        <Route path="approvals/:key" element={<ApprovalDetailPage />} />
        <Route path="issues" element={<IssuesWorkPage />} />
        <Route path="team" element={<TeamPage />} />
        <Route path="report" element={<ReportPage />} />
        <Route path="activity" element={<ActivityPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/projects" replace />} />
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
