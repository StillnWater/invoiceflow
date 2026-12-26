import { selectedCurrency } from '../utils/currency';
import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  withCredentials: true,
});

// Request interceptor
api.interceptors.request.use((config) => {
  if (config.method === 'get' || config.url.startsWith('/finance/')) {
    config.headers['X-Currency'] = selectedCurrency();
  }
  const owner = sessionStorage.getItem('invoiceflow-owner');
  if (owner && !config.url.startsWith('/auth/')) config.headers['X-Workspace'] = owner;
  return config;
});

// Response interceptor
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const url = error.config?.url || '';
    const onPublicPage = ['/login', '/register'].includes(window.location.pathname);

    // Redirect to login only for expired sessions on protected pages.
    // Never redirect for /auth/me probes or when already on a public page —
    // that caused an infinite reload loop that exhausted the rate limit.
    if (status === 401 && !onPublicPage && !url.includes('/auth/me')) {
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

export default api;