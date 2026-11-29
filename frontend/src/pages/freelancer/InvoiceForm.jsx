import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import api from '../../api/client';
import { formatMoney } from '../../utils/formatters';

const EMPTY_ITEM = { description: '', quantity: 1, unitPrice: 0 };

export function InvoiceFormPage() {
  const { id } = useParams();
  const isEdit = !!id;
  const navigate = useNavigate();

  const [clients, setClients] = useState([]);
  const [form, setForm] = useState({
    clientId: '',
    items: [{ ...EMPTY_ITEM }],
    taxRate: 0,
    dueDate: '',
    notes: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get('/clients').then(res => {
      setClients(res.data.clients);
      if (res.data.clients.length > 0 && !isEdit) {
        setForm(f => ({ ...f, clientId: res.data.clients[0]._id }));
      }
    }).catch(err => setError(err.response?.data?.message || 'Failed to load clients'));

    if (isEdit) {
      api.get(`/invoices/${id}`).then(res => {
        const inv = res.data.invoice;
        setForm({
          clientId: inv.client?._id || inv.client,
          items: inv.items.length ? inv.items : [{ ...EMPTY_ITEM }],
          taxRate: inv.taxRate,
          dueDate: new Date(inv.dueDate).toISOString().slice(0, 10),
          notes: inv.notes || '',
        });
      }).catch(err => setError(err.response?.data?.message || 'Failed to load invoice'));
    }
  }, [id, isEdit]);

  // Live preview (client-side only — the server recalculates the source of truth)
  const preview = form.items.reduce((sum, it) =>
    sum + Math.round((Number(it.quantity) || 0) * (Number(it.unitPrice) || 0) * 100), 0);
  const taxPaise = Math.round((preview * (Number(form.taxRate) || 0)) / 100);
  const totalPaise = preview + taxPaise;

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const setItem = (i, k) => (e) => {
    const items = [...form.items];
    items[i] = { ...items[i], [k]: k === 'description' ? e.target.value : Number(e.target.value) };
    setForm({ ...form, items });
  };

  const addItem = () => setForm({ ...form, items: [...form.items, { ...EMPTY_ITEM }] });
  const removeItem = (i) =>
    setForm({ ...form, items: form.items.length > 1 ? form.items.filter((_, x) => x !== i) : form.items });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const payload = {
        clientId: form.clientId,
        items: form.items,
        taxRate: Number(form.taxRate),
        dueDate: new Date(form.dueDate).toISOString(),
        notes: form.notes,
      };
      if (isEdit) {
        await api.put(`/invoices/${id}`, payload);
        navigate(`/freelancer/invoices/${id}`);
      } else {
        const res = await api.post('/invoices', payload);
        navigate(`/freelancer/invoices/${res.data.invoice._id}`);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Save failed');
      setBusy(false);
    }
  };

  if (clients.length === 0 && !error) return <div className="empty">Add a client first — invoices need a client.</div>;

  return (
    <div>
      <h1>{isEdit ? 'Edit draft invoice' : 'New invoice'}</h1>
      {error && <div className="error-text">{error}</div>}

      <form onSubmit={handleSubmit}>
        <div className="card">
          <div className="form-row">
            <div>
              <label>Client *</label>
              <select value={form.clientId} onChange={set('clientId')} required>
                <option value="">Select client…</option>
                {clients.map(c => <option key={c._id} value={c._id}>{c.name} ({c.email})</option>)}
              </select>
            </div>
            <div>
              <label>Due date *</label>
              <input type="date" value={form.dueDate} onChange={set('dueDate')} required />
            </div>
          </div>
        </div>

        <div className="card">
          <h2>Line items</h2>
          {form.items.map((item, i) => (
            <div key={i} className="form-row" style={{ alignItems: 'flex-end', marginBottom: '0.75rem' }}>
              <div style={{ flex: 3 }}>
                <label>Description</label>
                <input value={item.description} onChange={setItem(i, 'description')} required />
              </div>
              <div style={{ flex: 1 }}>
                <label>Qty</label>
                <input type="number" min="0.01" step="0.01" value={item.quantity} onChange={setItem(i, 'quantity')} required />
              </div>
              <div style={{ flex: 1.5 }}>
                <label>Unit price (₹)</label>
                <input type="number" min="0" step="0.01" value={item.unitPrice} onChange={setItem(i, 'unitPrice')} required />
              </div>
              <div style={{ flex: 'none' }}>
                <button type="button" className="secondary" onClick={() => removeItem(i)} disabled={form.items.length === 1}>✕</button>
              </div>
            </div>
          ))}
          <button type="button" className="secondary" onClick={addItem}>+ Add item</button>
        </div>

        <div className="card">
          <div className="form-row">
            <div>
              <label>Tax rate (%)</label>
              <input type="number" min="0" max="100" step="0.01" value={form.taxRate} onChange={set('taxRate')} />
            </div>
            <div>
              <label>Notes</label>
              <input value={form.notes} onChange={set('notes')} placeholder="Optional notes" />
            </div>
          </div>
          <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '1rem 0' }} />
          <div style={{ textAlign: 'right' }}>
            <div className="muted">Subtotal: {formatMoney(preview)}</div>
            <div className="muted">Tax: {formatMoney(taxPaise)}</div>
            <div style={{ fontSize: '1.2rem', fontWeight: 700 }}>Total: {formatMoney(totalPaise)}</div>
            <div className="muted" style={{ fontSize: '0.8rem' }}>Preview only — the server calculates the final amounts.</div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button type="submit" disabled={busy}>{busy ? 'Saving…' : isEdit ? 'Save changes' : 'Create draft'}</button>
          <button type="button" className="secondary" onClick={() => navigate(-1)}>Cancel</button>
        </div>
      </form>
    </div>
  );
}