import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ThemeProvider } from './context/ThemeContext';
import '@fontsource-variable/inter';
import './index.css';
import './workspace.css';

// Apply the saved theme before React paints to avoid a light-mode flash.
try {
  document.documentElement.dataset.theme =
    window.localStorage.getItem('invoiceflow-theme') === 'dark' ? 'dark' : 'light';
} catch {
  document.documentElement.dataset.theme = 'light';
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </React.StrictMode>
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => console.warn('Offline fallback unavailable'));
}
