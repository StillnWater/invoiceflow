import { useWorkspace } from '../../context/Workspace';
import { useEffect, useState } from 'react';
import { Paperclip, Plus } from 'lucide-react';
import api from '../../api/client';
import { Modal, ModalTrigger } from '../../components/Modal';
import { selectedCurrency } from '../../utils/currency';
import { formatMoney, toPaise, fromPaise } from '../../utils/formatters';
import { download, exportTable } from './invoiceExports';

const today = () => new Date().toISOString().slice(0, 10);
const categories = ['Software', 'Equipment', 'Travel', 'Office', 'Marketing', 'Professional fees', 'Other'];

async function attachment(file) {
  if (file.size > 3 * 1024 * 1024) throw Error('Choose a receipt smaller than 3 MB.');
  const base64 = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(Error('Could not read receipt.'));
    reader.readAsDataURL(file);
  });
  return { mime: file.type, base64 };
}

function ExpenseDialog({ expense, close, reload }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const id = expense._id;
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    const fields = new FormData(event.currentTarget);
    try {
      const file = fields.get('receipt');
      const data = {
        vendor: fields.get('vendor'), amount: toPaise(Number(fields.get('amount'))),
        date: fields.get('date'), category: fields.get('category'), notes: fields.get('notes'),
        attachment: file.size ? await attachment(file) : fields.has('remove') ? null : undefined,
      };
      if (id) await api.put('/finance/expenses/' + id, data);
      else await api.post('/finance/expenses', data);
      close();
      reload();
    } catch (err) {
      setError(err.response?.data?.message || err.message);
      setBusy(false);
    }
  }
  return <Modal title={id ? 'Edit expense' : 'Add expense'} onClose={close}>
    <form onSubmit={save}>
      <label>Vendor<input name="vendor" required maxLength={120} defaultValue={expense.vendor}/></label>
      <div className="form-row">
        <label>Amount ({selectedCurrency()})<input type="number" name="amount" step="0.01" min="0.01" required
          defaultValue={id ? fromPaise(expense.amount) : ''}/></label>
        <label>Paid on<input name="date" type="date" required max={today()} defaultValue={expense.date?.slice(0,10) || today()}/></label>
      </div>
      <label>Category<select name="category" defaultValue={expense.category}>
        {categories.map(c => <option key={c}>{c}</option>)}
      </select></label>
      <label>Notes<textarea name="notes" rows={2} maxLength={500} defaultValue={expense.notes}/></label>
      <label>{expense.mime ? 'Replace receipt' : 'Receipt'} · PDF, PNG or JPEG up to 3 MB
        <input name="receipt" type="file" accept="application/pdf,image/png,image/jpeg"/>
      </label>
      {expense.mime && <label><input name="remove" type="checkbox"/> Remove current receipt</label>}
      {error && <p role="alert" className="error-text">{error}</p>}
      <div className="bulk"><button disabled={busy}>Save expense</button><button type="button" className="secondary" onClick={close}>Cancel</button></div>
    </form>
  </Modal>;
}

export function Expenses() {
  const { can } = useWorkspace();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [month, setMonth] = useState('');
  const [category, setCategory] = useState('');
  const [query, setQuery] = useState(() => new URLSearchParams(location.search).get('q') || '');
  const [revision, setRevision] = useState(0);
  const reload = () => setRevision(r => r + 1);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    api.get('/finance/expenses', { signal: controller.signal })
      .then(res => setRows(res.data))
      .catch(() => { if (!controller.signal.aborted) setError('Could not load expenses.'); });
    return () => controller.abort();
  }, [revision]);
  const filtered = (rows || []).filter(r => r.date.startsWith(month) && (!category || r.category === category)
    && [r.vendor, r.notes].join(' ').toLowerCase().includes(query.toLowerCase()));
  async function remove(row) {
    if (!confirm('Delete this expense and its receipt?')) return;
    try { await api.delete('/finance/expenses/' + row._id); reload(); }
    catch { setError('Could not delete expense.'); }
  }
  async function receipt(row) {
    try {
      const result = await api.get('/finance/expenses/' + row._id + '/receipt', { responseType: 'blob' });
      download(result.data, 'Receipt-' + row._id + '.' + row.mime.split('/')[1]);
    } catch { setError('Receipt unavailable.'); }
  }
  function csv() {
    exportTable([['Date','Vendor','Category','Amount','Currency','Notes'],
      ...filtered.map(r => [r.date.slice(0,10), r.vendor, r.category, fromPaise(r.amount), r.currency, r.notes])], 'expenses.csv');
  }
  return <div className="finance">
    <div className="topbar"><h1>Expenses</h1><div className="actions">
      <button className="secondary" disabled={!filtered.length} onClick={csv}>Export CSV</button>
      {can('expenses') && <ModalTrigger onClick={() => setEditing({})}><Plus size={16}/>Add expense</ModalTrigger>}
    </div></div>
    {error && <p className="error-text" role="alert">{error}</p>}
    {rows ? <section className="card">
      <div className="controls">
        <input type="search" aria-label="Search expenses" placeholder="Vendor or notes" value={query} onChange={e => setQuery(e.target.value)}/>
        <input type="month" aria-label="Expense month" value={month} onChange={e => setMonth(e.target.value)}/>
        <select aria-label="Category" value={category} onChange={e => setCategory(e.target.value)}>
          <option value="">All categories</option>{categories.map(c => <option key={c}>{c}</option>)}
        </select>
        <button className="secondary" onClick={() => { setQuery(''); setMonth(''); setCategory(''); }}>Reset</button>
      </div>
      <div className="bulk">{filtered.length} expenses <strong>{formatMoney(filtered.reduce((n, r) => n + r.amount, 0))}</strong></div>
      {!filtered.length ? <p className="empty">{rows.length ? 'No matching expenses.' : 'Add a paid expense to include it in your financial reports.'}</p> :
        <table><thead><tr><th>Date</th><th>Vendor</th><th>Category</th><th>Amount</th><th>Actions</th></tr></thead>
          <tbody>{filtered.map(r => <tr key={r._id}>
            <td data-label="Date">{r.date.slice(0,10)}</td>
            <td data-label="Vendor">{r.vendor}<small>{r.notes}</small></td>
            <td data-label="Category">{r.category}</td><td data-label="Amount">{formatMoney(r.amount, r.currency)}</td>
            <td data-label="Actions"><div className="actions">
              {r.mime && <button className="secondary" onClick={() => receipt(r)}><Paperclip size={14}/>Receipt</button>}
              {can('expenses') && <><ModalTrigger className="secondary" onClick={() => setEditing(r)}>Edit</ModalTrigger>
              <button className="danger" onClick={() => remove(r)}>Delete</button></>}
            </div></td>
          </tr>)}</tbody>
        </table>}
    </section> : !error && <div className="skeleton">Loading expenses…</div>}
    {editing && <ExpenseDialog expense={editing} close={() => setEditing(null)} reload={reload}/>}
  </div>;
}
