import React from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { Layout } from "./components/Layout";
import { LoginPage } from "./pages/LoginPage";
import { DashboardPage } from "./pages/DashboardPage";
import { ReviewerQueuePage } from "./pages/ReviewerQueuePage";
import { NewClaimWizardPage } from "./pages/NewClaimWizardPage";
import { ClaimWorkspacePage } from "./pages/ClaimWorkspacePage";
import { PatientStatusPage } from "./pages/PatientStatusPage";
import { HospitalStatusPage } from "./pages/HospitalStatusPage";
import { PoliciesPage } from "./pages/PoliciesPage";
import { AuditTrailPage } from "./pages/AuditTrailPage";
import { AdminPage } from "./pages/AdminPage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const ProtectedRoute: React.FC<{ children: React.ReactNode; roles?: string[] }> = ({
  children,
  roles,
}) => {
  const { user, loading } = useAuth();
  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Loading session...</div>;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
};

export const AppRoutes: React.FC = () => (
  <Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route
      element={
        <ProtectedRoute>
          <Layout />
        </ProtectedRoute>
      }
    >
      <Route path="/" element={<DashboardPage />} />
      <Route
        path="/queue"
        element={
          <ProtectedRoute roles={["reviewer", "manager", "admin"]}>
            <ReviewerQueuePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/claims/new"
        element={
          <ProtectedRoute roles={["hospital", "reviewer", "manager", "admin"]}>
            <NewClaimWizardPage />
          </ProtectedRoute>
        }
      />
      <Route path="/claims/:claimId" element={<ClaimWorkspacePage />} />
      <Route path="/patient" element={<PatientStatusPage />} />
      <Route
        path="/hospital"
        element={
          <ProtectedRoute roles={["hospital", "reviewer", "manager", "admin"]}>
            <HospitalStatusPage />
          </ProtectedRoute>
        }
      />
      <Route path="/policies" element={<PoliciesPage />} />
      <Route
        path="/audit"
        element={
          <ProtectedRoute roles={["reviewer", "manager", "admin"]}>
            <AuditTrailPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin"
        element={
          <ProtectedRoute roles={["admin", "manager"]}>
            <AdminPage />
          </ProtectedRoute>
        }
      />
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>
);

export const App: React.FC = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  </QueryClientProvider>
);

export default App;
