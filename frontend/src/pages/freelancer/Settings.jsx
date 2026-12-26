import { useState } from 'react';
import api from '../../api/client';
import { useWorkspace } from '../../context/Workspace';
import { currencies } from '../../utils/currency';

const grants = { billing: 'Create, edit, send and void invoices', clients: 'Manage clients and logins',
  payments: 'Record and reverse payments', expenses: 'Manage expenses and attachments' };

export function Settings() {
  const { business, shared, owner, members, permissions, refresh, switchCurrency, switchWorkspace } = useWorkspace();
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  async function save(action, done) {
    setBusy(true);
    setMessage('');
    try { await action(); await refresh(); done?.(); setMessage('Saved'); }
    catch (err) { setMessage(err.response?.data?.message || 'Unable to save changes.'); }
    finally { setBusy(false); }
  }
  if (shared) return <section className="card">
    <h1>{business.name || owner.name}</h1>
    <p>{business.address} {business.phone}</p>
    <h2>Your permissions</h2>
    <p>View all business records</p>
    {permissions.map(key => <p key={key}>{grants[key]}</p>)}
    <button onClick={() => switchWorkspace('')}>Return to personal workspace</button>
  </section>;
  return <>
    <div className="topbar"><h1>Workspace settings</h1><span role="status">{message}</span></div>
    <div className="panels">
      <form className="card" onSubmit={event => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(event.currentTarget));
        save(() => api.put('/workspace/business', { ...values, days: Number(values.days) }), () => switchCurrency(values.currency));
      }}>
        <h2>Business profile</h2>
        <p className="muted">These details and defaults apply to new invoices.</p>
        <label>Business name<input name="name" placeholder={owner.name} defaultValue={business.name} maxLength={100}/></label>
        <label>Address<textarea name="address" defaultValue={business.address} maxLength={300}/></label>
        <label>Phone<input name="phone" defaultValue={business.phone} maxLength={40}/></label>
        <div className="form-row">
          <label>Default currency<select name="currency" defaultValue={business.currency || 'INR'}>
            {currencies.map(c => <option key={c}>{c}</option>)}
          </select></label>
          <label>Days to pay<input type="number" min="0" max="365" required name="days" defaultValue={business.days ?? 14}/></label>
        </div>
        <label>Default payment terms<textarea name="terms" defaultValue={business.terms} maxLength={500}/></label>
        <div className="bulk"><button disabled={busy}>Save profile</button></div>
      </form>
      <section className="card">
        <h2>Team access</h2>
        <p className="muted">Members can read all business records, including receipts. Grant only the changes they should be allowed to make.</p>
        {members.filter(m => m.member).map(m => <div className="team-member" key={m._id}>
          <strong>{m.member.email}</strong>
          <p>{m.permissions.join(', ') || 'Read only'}</p>
          <div className="actions">
            <button className="secondary" onClick={() => { setEmail(m.member.email); setSelected(m.permissions); }}>Edit</button>
            <button className="secondary" disabled={busy} onClick={() => {
              if (confirm('Remove access for ' + m.member.email + '?')) save(() => api.delete('/workspace/members/' + m._id));
            }}>Remove</button>
          </div>
        </div>)}
        <form onSubmit={e => {
          e.preventDefault();
          if (!confirm('Grant ' + email + ' access to all workspace records and the selected permissions?')) return;
          save(() => api.put('/workspace/members', { email, grants: selected }), () => { setEmail(''); setSelected([]); });
        }}>
          <label>Existing freelancer email<input type="email" value={email} required onChange={e => setEmail(e.target.value)}/></label>
          {Object.entries(grants).map(([key, title]) => <label className="grant" key={key}>
            <input type="checkbox" checked={selected.includes(key)} onChange={e => setSelected(e.target.checked ?
              [...selected, key] : selected.filter(k => k !== key))}/>{title}
          </label>)}
          <button disabled={busy}>Save access</button>
        </form>
      </section>
    </div>
  </>;
}
