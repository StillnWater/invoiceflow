import { WorkspaceProvider } from './context/Workspace';
import { Settings } from './pages/freelancer/Settings';
import { AuditPage } from './pages/admin/Audit';
import { Expenses } from './pages/freelancer/Expenses';
import { Collections } from './pages/freelancer/Collections';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RequireAuth } from './components/ProtectedRoute';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/Login';
import { RegisterPage } from './pages/Register';
import { lazy, Suspense } from 'react';
import { ClientsPage } from './pages/freelancer/Clients';
import { InvoicesPage } from './pages/freelancer/Invoices';
import { InvoiceFormPage } from './pages/freelancer/InvoiceForm';
import { InvoiceDetailPage } from './pages/freelancer/InvoiceDetail';
import { ClientStatementPage } from './pages/freelancer/ClientStatement';
import { MyInvoicesPage } from './pages/client/MyInvoices';
import { InvoiceViewPage } from './pages/client/InvoiceView';
import { MyPaymentsPage } from './pages/client/MyPayments';
import { AdminOverviewPage } from './pages/admin/AdminOverview';
import { AdminUsersPage } from './pages/admin/AdminUsers';

const Reports = lazy(() => import('./pages/freelancer/Reports'));
const FreelancerDashboard = lazy(() => import('./pages/freelancer/Dashboard'));

function HomeRedirect() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'FREELANCER') return <Navigate to="/freelancer" replace />;
  if (user.role === 'CLIENT') return <Navigate to="/client" replace />;
  return <Navigate to="/admin" replace />;
}

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/" element={<HomeRedirect />} />

          <Route element={<RequireAuth><WorkspaceProvider><Layout /></WorkspaceProvider></RequireAuth>}>
            <Route path="/freelancer/settings" element={<Settings />} />
            <Route path="/admin/audit" element={<AuditPage />} />
            {/* Freelancer */}
            <Route path="/freelancer" element={<Suspense fallback={<div className="skeleton" role="status">Loading dashboard…</div>}><FreelancerDashboard /></Suspense>} />
            <Route path="/freelancer/expenses" element={<Expenses />} />
            <Route path="/freelancer/reports" element={<Suspense fallback={<div className="skeleton">Loading reports…</div>}><Reports /></Suspense>} />
            <Route path="/freelancer/payments" element={<Collections />} />
            <Route path="/freelancer/clients/:id" element={<Collections />} />
            <Route path="/freelancer/clients" element={<ClientsPage />} />
            <Route path="/freelancer/clients/:id/statement" element={<ClientStatementPage />} />
            <Route path="/freelancer/invoices" element={<InvoicesPage />} />
            <Route path="/freelancer/invoices/new" element={<InvoiceFormPage />} />
            <Route path="/freelancer/invoices/:id" element={<InvoiceDetailPage />} />
            <Route path="/freelancer/invoices/:id/edit" element={<InvoiceFormPage />} />

            {/* Client */}
            <Route path="/client" element={<MyInvoicesPage />} />
            <Route path="/client/invoices/:id" element={<InvoiceViewPage />} />
            <Route path="/client/payments" element={<MyPaymentsPage />} />

            {/* Admin */}
            <Route path="/admin" element={<AdminOverviewPage />} />
            <Route path="/admin/users" element={<AdminUsersPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;