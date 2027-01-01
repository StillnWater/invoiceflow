import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, Search, Settings } from 'lucide-react';
import { Modal, ModalTrigger } from './Modal';
import { useWorkspace } from '../context/Workspace';
import { useAuth } from '../context/AuthContext';
import api from '../api/client';

export function WorkspaceTools({ links }) {
  const [mode, setMode] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [events, setEvents] = useState([]);
  const [opened, setOpened] = useState(0);
  const [searchError, setSearchError] = useState('');
  const [notificationError, setNotificationError] = useState('');
  const [searchStatus, setSearchStatus] = useState('idle');
  const navigate = useNavigate();
  const { user } = useAuth();
  const { shared, owner, teams, switchWorkspace } = useWorkspace();
  const unread = events.filter(e => !e.read);
  const pages = user.role === 'FREELANCER' ? [...links, { label: 'Workspace settings', to: '/freelancer/settings' }] : links;
  const choices = [...pages.filter(l => l.label.toLowerCase().includes(query.trim().toLowerCase())), ...results];
  useEffect(() => {
    const openSearch = event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) {
        event.preventDefault();
        setMode('search');
      }
    };
    window.addEventListener('keydown', openSearch);
    return () => window.removeEventListener('keydown', openSearch);
  }, []);
  // Fetch on mount for the unread badge and again each time the bell is
  // opened (`opened` increments). Mode changes alone must not abort this
  // request or clear/replace the search dialog's error.
  useEffect(() => {
    setNotificationError('');
    const controller = new AbortController();
    api.get('/workspace/notifications', { signal: controller.signal }).then(r => setEvents(r.data))
      .catch(() => { if (!controller.signal.aborted) setNotificationError('Could not load notifications.'); });
    return () => controller.abort();
  }, [opened]);
  useEffect(() => {
    setResults([]);
    if (mode !== 'search' || !query.trim()) {
      setSearchStatus('idle');
      setSearchError('');
      return;
    }
    setSearchError('');
    setSearchStatus('loading');
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api.get('/workspace/search', { params: { q: query }, signal: controller.signal })
        .then(r => { setResults(r.data); setSearchStatus('success'); })
        .catch(() => {
          if (!controller.signal.aborted) { setSearchError('Search unavailable.'); setSearchStatus('error'); }
        });
    }, 220);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [mode, query]);
  const close = () => { setMode(''); setQuery(''); setResults([]); setSearchError(''); setNotificationError(''); setSearchStatus('idle'); };
  async function mark(list) {
    try {
      await api.patch('/workspace/preferences', { read: list.map(e => e.id) });
      setEvents(prev => prev.map(e => list.some(l => l.id === e.id) ? { ...e, read: true } : e));
    } catch { setNotificationError('Could not update notifications.'); }
  }
  return <>
    {user.role === 'FREELANCER' && !!teams.length && <select className="team-picker" aria-label="Workspace" value={shared ? owner.id : ''}
      onChange={e => switchWorkspace(e.target.value)}>
      <option value="">Personal</option>
      {teams.map(t => <option key={t._id} value={t.owner._id}>{t.owner.name}</option>)}
    </select>}
    <ModalTrigger className="secondary find" aria-label="Search workspace" title="Search (Ctrl + K)" onClick={() => setMode('search')}>
      <Search size={17}/><span>Search</span><kbd>⌘ / Ctrl K</kbd>
    </ModalTrigger>
    <ModalTrigger className="secondary bell" aria-label={'Notifications, ' + unread.length + ' unread'} onClick={() => { setOpened(n => n + 1); setMode('alerts'); }}>
      <Bell size={18}/>{!!unread.length && <i/>}
    </ModalTrigger>
    {user.role === 'FREELANCER' && <Link className="gear" title="Workspace settings" aria-label="Workspace settings" to="/freelancer/settings"><Settings size={18}/></Link>}
    {mode && <Modal title={mode === 'search' ? 'Search workspace' : 'Notifications'} onClose={close}>
      {(mode === 'search' ? searchError : notificationError) && <p role="alert">{mode === 'search' ? searchError : notificationError}</p>}
      {mode === 'search' ? <>
        <input type="search" aria-label="Search" placeholder="Find a page or record" maxLength={80} value={query}
          onChange={e => setQuery(e.target.value)} onKeyDown={e => {
            if (e.key === 'Enter' && choices.length) { close(); navigate(choices[0].to); }
          }}/>
        {searchStatus === 'loading' && <p className="empty" role="status">Searching…</p>}
        {!choices.length && searchStatus === 'success' && <p className="empty">No matches</p>}
        {choices.map((item,i) => <Link className="entry" key={i} to={item.to} onClick={close}>
          <span>{item.label}</span><small>{item.detail || 'Page'}</small>
        </Link>)}
      </> : <>
        {!!unread.length && <button className="secondary" onClick={() => mark(unread)}>Mark all read</button>}
        {!events.length && <p className="empty">No notifications yet.</p>}
        {events.map(item => <Link className="entry" key={item.id} to={item.to} onClick={() => { if (!item.read) mark([item]); close(); }}>
          <span>{!item.read && '● '}{item.label}</span><small>{new Date(item.date).toLocaleDateString('en-IN')}</small>
        </Link>)}
      </>}
    </Modal>}
  </>;
}
