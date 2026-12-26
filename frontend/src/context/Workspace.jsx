import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';
import api from '../api/client';
import { selectedCurrency } from '../utils/currency';

const Context = createContext(null);
export const useWorkspace = () => useContext(Context);

export function WorkspaceProvider({ children }) {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [currency, setCurrency] = useState(selectedCurrency);
  const switchCurrency = value => {
    sessionStorage.setItem('invoiceflow-currency', value);
    setCurrency(value);
  };
  const switchWorkspace = id => {
    if (id) sessionStorage.setItem('invoiceflow-owner', id);
    else sessionStorage.removeItem('invoiceflow-owner');
    sessionStorage.removeItem('invoiceflow-currency');
    window.location.assign('/freelancer');
  };
  const refresh = useCallback(async () => {
    const res = await api.get('/workspace');
    if (!sessionStorage.getItem('invoiceflow-currency') && res.data.business?.currency) switchCurrency(res.data.business.currency);
    setData(res.data);
    setError(false);
  }, []);
  useEffect(() => { refresh().catch(() => setError(true)); }, [refresh]);
  if (error && !data) return <div className="auth-page card">
    <p>Workspace unavailable. Check your connection or access.</p>
    <button onClick={() => switchWorkspace('')}>Return to personal workspace</button>
    <button className="secondary" onClick={() => window.location.assign('/login')}>Log in</button>
  </div>;
  if (!data) return <div className="skeleton">Opening workspace…</div>;
  const can = permission => !data.shared || data.permissions.includes(permission);
  const scope = (user._id || user.id) + (data.shared ? ':' + data.owner.id : '');
  return <Context.Provider value={{ ...data, scope, can, currency, switchCurrency, switchWorkspace, refresh }}>
    {children}
  </Context.Provider>;
}
