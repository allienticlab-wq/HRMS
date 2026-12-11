import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AuthGateway } from './components/AuthGateway';
import { PortalShell, PortalVariant } from './components/PortalShell';
import { ApiDocsPage } from './components/modules/PayrollGovernanceModules';
import { PublicOnboardingPage } from './components/PublicOnboardingPage';
import { OfflineIndicator } from './components/PWAInstallButton';
import { isAdminPortalRole } from './lib/rbac';

const ProtectedPortal: React.FC<{ variant: PortalVariant }> = ({ variant }) => {
  const { user, loading, whitelabel } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Loading {whitelabel.brandName}...
      </div>
    );
  }

  if (!user) {
    return <AuthGateway portal={variant} />;
  }

  if (variant === 'admin' && !isAdminPortalRole(user.role)) {
    return <Navigate to="/employee" replace />;
  }

  return <PortalShell variant={variant} />;
};

const HomeRedirect: React.FC = () => {
  const { user, loading, whitelabel } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Loading {whitelabel.brandName}...
      </div>
    );
  }
  if (!user) return <AuthGateway portal="employee" />;
  if (isAdminPortalRole(user.role)) return <Navigate to="/admin" replace />;
  return <Navigate to="/employee" replace />;
};

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<HomeRedirect />} />
          <Route path="/admin" element={<ProtectedPortal variant="admin" />} />
          <Route path="/employee" element={<ProtectedPortal variant="employee" />} />
          <Route path="/onboard/:token" element={<PublicOnboardingPage />} />
          {/* Redirect any legacy secondary portal paths cleanly to the two active portals */}
          <Route path="/admin/*" element={<Navigate to="/admin" replace />} />
          <Route path="/manager" element={<Navigate to="/admin" replace />} />
          <Route path="/api-docs" element={<ApiDocsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <OfflineIndicator />
      </BrowserRouter>
    </AuthProvider>
  );
}
