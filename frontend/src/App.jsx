import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RequireAuth } from './components/ProtectedRoute';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/Login';
import { RegisterPage } from './pages/Register';
import FreelancerDashboard from './pages/freelancer/Dashboard';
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

          <Route element={<RequireAuth><Layout /></RequireAuth>}>
            {/* Freelancer */}
            <Route path="/freelancer" element={<FreelancerDashboard />} />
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