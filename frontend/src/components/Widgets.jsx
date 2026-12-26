import { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { useWorkspace } from '../context/Workspace';
import { Modal, ModalTrigger } from './Modal';
import api from '../api/client';

const labels = { metrics: 'Financial totals', revenue: 'Revenue overview', status: 'Invoice status',
  activity: 'Recent activity', reminders: 'Payment reminders', clients: 'Top clients' };

export function Widgets() {
  const { hidden, refresh } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [excluded, setExcluded] = useState([]);
  const [error, setError] = useState('');
  return <>
    <ModalTrigger className="secondary" onClick={() => { setExcluded(hidden); setOpen(true); }}>
      <SlidersHorizontal size={16}/>Customize
    </ModalTrigger>
    {open && <Modal title="Dashboard widgets" onClose={() => setOpen(false)}>
      {Object.entries(labels).map(([key, label]) => <label className="grant" key={key}>
        <input type="checkbox" checked={!excluded.includes(key)} onChange={e => setExcluded(e.target.checked
          ? excluded.filter(id => id !== key) : [...excluded, key])}/>{label}
      </label>)}
      {error && <div role="alert">{error}</div>}
      <div className="actions">
        <button disabled={excluded.length === Object.keys(labels).length} onClick={async () => {
          try { await api.patch('/workspace/preferences', { hidden: excluded }); await refresh(); setOpen(false); }
          catch { setError('Could not save preferences.'); }
        }}>Save layout</button>
        <button className="secondary" onClick={() => setExcluded([])}>Show all</button>
      </div>
    </Modal>}
  </>;
}
