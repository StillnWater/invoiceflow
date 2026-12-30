import { useWorkspace } from '../../context/Workspace';
import { DraftAssistant } from '../../components/DraftAssistant';
import { currencies, selectedCurrency } from '../../utils/currency';
import { GstForm } from '../../components/Gst';
import { Templates } from './Templates';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams, useOutletContext } from 'react-router-dom';
import api from '../../api/client';
import { Branding, InvoicePreview } from './InvoicePreview';

const EMPTY_ITEM = { description: '', quantity: 1, unitPrice: 0 };
const initial = {
  clientId: '', items: [EMPTY_ITEM], taxRate: 0, discountRate: 0, currency: 'INR', gst: null,
  notes: '', terms: '', template: 'Indigo', frequency: 'none', dueDate: '', logo: '', signature: '',
};

export function InvoiceFormPage({ quotation = false }) {
  const { id } = useParams();
  const [search] = useSearchParams();
  const copy = id || quotation ? null : search.get('copy');
  const { can, scope, business, owner, shared } = useWorkspace();
  if (!can('billing')) return <p>Invoice editing requires billing access.</p>;
  const cacheKey = ['invoiceflow', scope, quotation ? 'new-quote' : id || (copy ? 'copy-' + copy : 'new')].join(':');
  return <Editor key={cacheKey} {...{ id, copy, cacheKey, business, shared, quotation }} user={{ ...owner, name: business.name || owner.name }}/>;
}

function Editor({ id, copy, user, cacheKey, business, shared, quotation }) {
  const navigate = useNavigate();
  const location = useLocation();
  // A direct entry (new tab / pasted URL) is React Router's initial entry:
  // key 'default'. navigate(-1) there stays put, so fall back in-app instead.
  // In-app arrivals have a generated key and keep the ordinary back behavior.
  const cancel = () => {
    if (location.key && location.key !== 'default') navigate(-1);
    else navigate(quotation ? '/freelancer/quotes'
      : id ? '/freelancer/invoices/' + encodeURIComponent(id) : '/freelancer/invoices');
  };
  const { switchCurrency } = useOutletContext();
  const isEdit = !!id;
  const [clients, setClients] = useState(null);
  const [form, setForm] = useState(null);
  const [original, setOriginal] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([api.get('/clients'), id || copy ? api.get('/invoices/' + encodeURIComponent(id || copy)) : null])
      .then(([list, response]) => {
        if (!active) return;
        const inv = response?.data.invoice;
        if (id && inv.status !== 'DRAFT') throw Error('Only drafts can be edited.');
        const base = { ...initial, currency: selectedCurrency() };
        if (!inv) {
          base.terms = business.terms || '';
          if (Number.isInteger(business.days)) base.dueDate = new Date(Date.now() + business.days * 86400000).toISOString().slice(0, 10);
        }
        if (inv) {
          for (const key of Object.keys(initial)) base[key] = inv[key] ?? initial[key];
          base.clientId = inv.client?._id || inv.client;
          base.number = id ? inv.number : '';
          base.dueDate = id ? inv.dueDate.slice(0, 10) : '';
          if (copy) base.frequency = 'none';
        }
        setClients(quotation ? list.data.clients.filter(client => !client.archived) : list.data.clients);
        setOriginal(base);
        let restored;
        try { restored = JSON.parse((shared ? sessionStorage : localStorage).getItem(cacheKey)); } catch { /* unavailable */ }
        setForm(restored || base);
        if (restored) setNotice('Restored from this browser');
      }).catch(err => active && setError(err.response?.data?.message || err.message));
    return () => { active = false; };
  }, [id, copy, cacheKey]);

  useEffect(() => {
    if (!form || form === original) return;
    try {
      (shared ? sessionStorage : localStorage).setItem(cacheKey, JSON.stringify(form));
      setNotice('Autosaved in this browser');
    } catch { setNotice('Local autosave unavailable. Save manually.'); }
  }, [form, original, cacheKey, shared]);

  function clearLocal() {
    try { (shared ? sessionStorage : localStorage).removeItem(cacheKey); } catch { /* unavailable */ }
  }
  const change = patch => setForm(current => ({ ...current, ...patch }));
  const set = key => e => change({ [key]: e.target.value });
  const setItem = (index, key) => e => change({ items: form.items.map((item, i) => i === index
    ? { ...item, [key]: key === 'description' ? e.target.value : Number(e.target.value) } : item) });
  const addItem = () => change({ items: [...form.items, { ...EMPTY_ITEM }] });
  const removeItem = index => change({ items: form.items.filter((_, i) => i !== index) });

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = { ...form, discountRate: Number(form.discountRate), taxRate: Number(form.taxRate) };
      const res = quotation ? await api.post('/quotes', { ...payload, validUntil: form.dueDate, frequency: 'none' })
        : id ? await api.put('/invoices/' + id, payload) : await api.post('/invoices', payload);
      clearLocal();
      switchCurrency(form.currency);
      if (quotation) {
        navigate('/freelancer/quotes/' + res.data.quote._id, { replace: true });
        return;
      }
      navigate('/freelancer/invoices/' + res.data.invoice._id, {
        replace: true, state: { message: id ? 'Draft updated' : 'Draft created' },
      });
    } catch (err) {
      setError(err.response?.data?.message || 'Save failed');
      setBusy(false);
    }
  }

  if (!clients) return error
    ? <div className="error-text" role="alert">{error}</div>
    : <div className="skeleton" role="status">Loading clients…</div>;
  if (!clients.length) return <div className="empty">
    Add a client before creating your first {quotation ? 'quote' : 'invoice'}. <Link to="/freelancer/clients?add=1">Add client</Link>
  </div>;

  return (
    <div>
      <h1>{quotation ? 'New quotation' : isEdit ? 'Edit draft invoice' : copy ? 'Duplicate invoice' : 'New invoice'}</h1>
      {quotation && <p className="muted">Save an estimate for your client. It will not create an invoice, payment or ledger entry.</p>}
      {error && <div className="error-text" role="alert">{error}</div>}

      <div className="editor">
      <form onSubmit={handleSubmit}>
        <div className="save-note">
          <span role="status">{notice || 'Changes autosave in this browser'}</span>
          {notice && <button type="button" className="secondary" onClick={() => {
            if (confirm('Discard unsaved changes?')) { clearLocal(); setForm(original); setNotice(''); }
          }}>Discard changes</button>}
        </div>
        <fieldset disabled={busy || uploading}>
        <Templates key={form.currency} form={form} change={change}/>
        <div className="card">
          <div className="form-row">
            <div>
              <label htmlFor="client">Client *</label>
              <select id="client" value={form.clientId} onChange={set('clientId')} required>
                <option value="">Select client…</option>
                {clients.map(c => <option key={c._id} value={c._id}>{c.name} ({c.email})</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="duedate">{quotation ? 'Valid until' : 'Due date'} *</label>
              <input id="duedate" type="date" value={form.dueDate} onChange={set('dueDate')} required />
            </div>
          </div>
        </div>

        <div className="card">
          <label>{quotation ? 'Quotation currency' : 'Invoice currency'}
            <select value={form.currency} onChange={e => change({ currency: e.target.value, gst: null })}>
              {currencies.map(c => <option key={c}>{c}</option>)}
            </select>
          </label>
          <p className="muted">Amounts stay unchanged when switching currency. No exchange rate is applied.</p>
        </div>
        <div className="card">
          <h2>Line items</h2>
          {form.items.map((item, i) => (
            <div key={i} className="item-line" style={{ alignItems: 'flex-end', marginBottom: '0.75rem' }}>
              <div style={{ flex: 3 }}>
                <DraftAssistant kind="item" value={item.description} apply={text => change({ items: form.items.map((row,j) => j === i ? { ...row, description: text } : row) })}/>
                <label htmlFor={`description-${i}`}>Description</label>
                <input id={`description-${i}`} value={item.description} onChange={setItem(i, 'description')} required />
              </div>
              <div style={{ flex: 1 }}>
                <label htmlFor={`qty-${i}`}>Qty</label>
                <input id={`qty-${i}`} type="number" min="0.01" step="0.01" value={item.quantity} onChange={setItem(i, 'quantity')} required />
              </div>
              <div style={{ flex: 1.5 }}>
                <label htmlFor={`unitprice-${i}`}>Unit price ({form.currency})</label>
                <input id={`unitprice-${i}`} type="number" min="0" step="0.01" value={item.unitPrice} onChange={setItem(i, 'unitPrice')} required />
              </div>
              <div style={{ flex: 'none' }}>
                <button type="button" className="secondary" aria-label={`Remove item ${i + 1}`} onClick={() => removeItem(i)} disabled={form.items.length === 1}>✕</button>
              </div>
            </div>
          ))}
          <button type="button" className="secondary" onClick={addItem}>+ Add item</button>
        </div>

        <div className="card">
          <div className="form-row">
            <div>
              <label htmlFor="taxrate">Tax rate (%)</label>
              <input id="taxrate" type="number" min="0" max="100" step="0.01" value={form.taxRate} onChange={set('taxRate')} />
            </div>
            <div>
              <label htmlFor="discount">Discount (%)</label>
              <input id="discount" type="number" min="0" max="100" step="0.01" value={form.discountRate} onChange={set('discountRate')}/>
            </div>
          </div>
          <label htmlFor="terms">Payment terms</label>
          <input id="terms" value={form.terms} maxLength={500} onChange={set('terms')} placeholder="e.g. Bank transfer within 14 days"/>
          <label htmlFor="notes">Notes</label>
          <textarea id="notes" value={form.notes} onChange={set('notes')} placeholder="Optional notes"/>
          {!quotation && <><label htmlFor="frequency">Repeat after sending</label>
          <select id="frequency" value={form.frequency} onChange={set('frequency')}>
            <option value="none">One time</option>
            <option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option>
          </select>
          {form.frequency !== 'none' && <p className="muted">Each cycle creates a draft with the same payment window. Review and send it manually.</p>}</>}
        </div>
        <GstForm quotation={quotation} form={form} change={change}/>
        <Branding {...{ form, change, setError, setUploading }}/>
        {error && <p className="error-text">{error}</p>}
        <div className="actions">
          <button type="submit">{busy ? 'Saving…' : quotation ? 'Create quote' : isEdit ? 'Save changes' : 'Create draft'}</button>
          <button type="button" className="secondary" onClick={cancel}>Cancel</button>
        </div>
        </fieldset>
      </form>
      <InvoicePreview quotation={quotation} form={form} user={user} client={clients.find(c => c._id === form.clientId)}/>
      </div>
    </div>
  );
}
