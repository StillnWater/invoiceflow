import { useState } from 'react';
import { useWorkspace } from '../../context/Workspace';

export function Templates({ form, change }) {
  const { scope } = useWorkspace();
  const key = 'invoiceflow:templates:' + scope + (form.currency === 'INR' ? '' : ':' + form.currency);
  const [templates, setTemplates] = useState(() => {
    try { return JSON.parse(localStorage.getItem(key)) || []; }
    catch { return []; }
  });
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');

  function store(next, text) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setTemplates(next);
      setName('');
      setMessage(text);
    } catch { setMessage('Could not save templates. Check browser storage.'); }
  }

  function save() {
    const title = name.trim();
    if (templates.some(t => t.title === title) && !confirm('Replace the existing template?')) return;
    const { items, taxRate, discountRate, terms, notes, logo, signature, template } = form;
    const values = { items, taxRate, discountRate, terms, notes, logo, signature, template };
    store([...templates.filter(t => t.title !== title), { title, values }], 'Saved ' + title);
  }

  return <details className="templates card" open={templates.length > 0 || undefined}>
    <summary>My templates</summary>
    <p className="muted">Reuse items, rates, terms, notes and branding in this browser. Client, dates and schedules stay separate.</p>
    {templates.map(t => <div className="bulk" key={t.title}>
      <strong>{t.title}</strong>
      <button type="button" className="secondary" onClick={() => {
        if (!confirm('Replace items, rates, terms, notes and branding with this template?')) return;
        change(t.values);
        setMessage('Applied ' + t.title);
      }}>Apply</button>
      <button type="button" className="secondary" onClick={() => {
        if (confirm('Delete this saved template?')) store(templates.filter(item => item !== t), 'Template deleted');
      }}>Delete</button>
    </div>)}
    <label htmlFor="templateName">Template name</label>
    <div className="controls">
      <input id="templateName" maxLength={60} value={name} placeholder="Monthly retainer" onChange={e => setName(e.target.value)}/>
      <button type="button" className="secondary" disabled={!name.trim()} onClick={save}>Save template</button>
    </div>
    <p role="status">{message}</p>
  </details>;
}
