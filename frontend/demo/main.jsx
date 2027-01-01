import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, NavLink, Navigate, Outlet, Route, Routes, matchPath, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, CircleHelp, FileText, LayoutDashboard, Moon, RotateCcw, ShieldCheck, Sun, Users, Wallet } from 'lucide-react';
import Dashboard from '../src/pages/freelancer/Dashboard';
import { InvoicesPage } from '../src/pages/freelancer/Invoices';
import { InvoiceDetailPage } from '../src/pages/freelancer/InvoiceDetail';
import { ClientsPage } from '../src/pages/freelancer/Clients';
import { Collections } from '../src/pages/freelancer/Collections';
import { ClientStatementPage } from '../src/pages/freelancer/ClientStatement';
import '@fontsource-variable/inter';
import '../src/index.css';
import '../src/workspace.css';
import './demo.css';

const links = [
  ['/freelancer', 'Dashboard', LayoutDashboard],
  ['/freelancer/invoices', 'Invoices', FileText],
  ['/freelancer/clients', 'Clients', Users],
  ['/freelancer/payments', 'Payments', Wallet],
];

const pageTitles = [
  ...links.map(([path, label]) => [path, label]),
  ['/freelancer/invoices/:id', 'Invoice details'],
  ['/freelancer/clients/:id', 'Client payments'],
  ['/freelancer/clients/:id/statement', 'Client statement'],
];

function DemoLayout() {
  const [dark, setDark] = useState(false);
  const [showGuide, setShowGuide] = useState(true);
  const [resetKey, setResetKey] = useState(0);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const dashboard = pathname === '/freelancer';
  const pageTitle = pageTitles.find(([path]) => matchPath(path, pathname))?.[1];
  const main = useRef(null);
  const visitedPath = useRef(null);
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; }, [dark]);
  useEffect(() => {
    // Unknown paths redirect to the dashboard, so they are not a visited page.
    if (!pageTitle) return;
    document.title = pageTitle + ' | InvoiceFlow demo';
    if (visitedPath.current && visitedPath.current !== pathname) main.current.focus();
    visitedPath.current = pathname;
  }, [pathname, pageTitle]);
  return <div className="layout demo-layout">
    <a className="skip" href="#demo-content" onClick={event => {
      event.preventDefault();
      document.getElementById('demo-content').focus();
    }}>Skip to content</a>
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark" aria-hidden="true"><span/><span/></span>InvoiceFlow</div>
      <div className="nav-section-label">Sample workspace</div>
      <nav aria-label="Demo navigation">{links.map(([to, label, Icon], i) =>
        <NavLink key={to} to={to} end={!i} className={({ isActive }) => isActive ? 'active' : ''}><Icon size={18}/>{label}</NavLink>
      )}</nav>
      <div className="demo-side-note"><ShieldCheck size={20}/><strong>Safe to explore</strong><p>All records are fictional. Your real workspace is not connected.</p></div>
    </aside>
    <main id="demo-content" ref={main} className="main" tabIndex={-1} aria-label={pageTitle}>
      <header className="app-topbar demo-toolbar">
        <span className="demo-badge"><ShieldCheck size={15}/> READ-ONLY DEMO</span>
        <div className="demo-toolbar-actions">
          <button className="secondary" onClick={() => { setShowGuide(dashboard ? !showGuide : true); if (!dashboard) navigate('/freelancer'); }}
            aria-expanded={showGuide && dashboard}><CircleHelp size={17}/> Guide</button>
          <button className="secondary" aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} onClick={() => setDark(!dark)}>
            {dark ? <Sun size={18}/> : <Moon size={18}/>}
          </button>
          <button className="secondary" onClick={() => { setDark(false); setShowGuide(true); setResetKey(value => value + 1); navigate('/freelancer', { replace: true }); }}
            aria-label="Reset demo"><RotateCcw size={16}/> Reset</button>
        </div>
      </header>
      {dashboard && showGuide ? <section className="demo-hero card" aria-labelledby="demo-title">
        <div className="demo-hero-copy">
          <span className="demo-eyebrow">EXPLORE THE PRODUCT</span>
          <h2 id="demo-title">Your freelance finances, in one place.</h2>
          <p>Follow sample invoices from issue to collection. No sign-in, payments, emails or account data. Amounts are illustrative, in INR.</p>
          <div className="demo-step-links">
            <NavLink className="btn" to="/freelancer/invoices?view=outstanding">Explore outstanding invoices <ArrowRight size={17}/></NavLink>
            <NavLink className="btn outline" to="/freelancer/clients">Browse sample clients</NavLink>
          </div>
        </div>
        <button className="secondary demo-hide" onClick={() => setShowGuide(false)}>Hide guide</button>
      </section> : <p className="demo-note">Fictional sample workspace · No real transactions or changes are possible.</p>}
      <Outlet key={pathname + ':' + resetKey}/>
    </main>
  </div>;
}

function DemoApp() {
  return <HashRouter><Routes><Route element={<DemoLayout/>}>
    <Route path="/freelancer" element={<Dashboard readOnlyDemo/>}/>
    <Route path="/freelancer/invoices" element={<InvoicesPage readOnlyDemo/>}/>
    <Route path="/freelancer/invoices/:id" element={<InvoiceDetailPage readOnlyDemo/>}/>
    <Route path="/freelancer/clients" element={<ClientsPage/>}/>
    <Route path="/freelancer/clients/:id" element={<Collections readOnlyDemo/>}/>
    <Route path="/freelancer/clients/:id/statement" element={<ClientStatementPage/>}/>
    <Route path="/freelancer/payments" element={<Collections readOnlyDemo/>}/>
    <Route path="*" element={<Navigate to="/freelancer" replace/>}/>
  </Route></Routes></HashRouter>;
}

createRoot(document.getElementById('root')).render(<DemoApp/>);
