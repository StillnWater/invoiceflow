import { useWorkspace } from '../../context/Workspace';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, ArrowUpDown, Copy, SlidersHorizontal } from 'lucide-react';
import api from '../../api/client';
import { formatMoney, formatDate, statusLabel } from '../../utils/formatters';
import { StatusBadge } from '../../components/Modal';
import { downloadCsv, downloadPdfs } from './invoiceExports';

const statuses = ['DRAFT', 'SENT', 'PARTIALLY_PAID', 'PAID', 'VOID'];
const columns = { number: 'Number', issueDate: 'Issue date', dueDate: 'Due date', total: 'Total', status: 'Status' };
const filters = { from: 'Issued from', to: 'Issued through', min: 'Minimum amount', max: 'Maximum amount' };

export function InvoicesPage() {
  const { can } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const [response, setResponse] = useState(null);
  const current = response?.params === params ? response : null;
  const result = current?.data;
  const [selected, setSelected] = useState([]);
  const [exportError, setExportError] = useState('');
  const error = current?.error || exportError;
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(() => Object.keys(filters).some(key => params.has(key)));
  const page = Number(params.get('page') || 1);
  const sort = params.get('sort');
  const asc = params.get('order') === 'asc';
  const rows = result?.invoices || [];

  function update(patch) {
    const next = new URLSearchParams(params);
    next.delete('page');
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next, { replace: true });
  }

  useEffect(() => {
    const controller = new AbortController();
    setExportError('');
    setSelected([]);
    const timer = setTimeout(() => {
      const query = new URLSearchParams(params);
      query.set('page', String(page));
      query.set('limit', 10);
      api.get('/invoices?' + query, { signal: controller.signal })
        .then(res => { if (!controller.signal.aborted) setResponse({ params, data: res.data }); })
        .catch(err => { if (!controller.signal.aborted) setResponse({ params, error: err.response?.data?.message || 'Could not load invoices' }); });
    }, params.has('q') ? 260 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [params]);

  async function exportRows(download) {
    setBusy(true);
    setExportError('');
    try { await download(selected); }
    catch { setExportError('Export failed. Please retry in a moment.'); }
    finally { setBusy(false); }
  }

  function heading(key) {
    const Icon = sort !== key ? ArrowUpDown : asc ? ArrowUp : ArrowDown;
    return <th aria-sort={sort === key ? asc ? 'ascending' : 'descending' : 'none'}>
      <button onClick={() => update({ sort: key, order: sort === key && asc ? 'desc' : 'asc' })}>{columns[key]}<Icon size={13}/></button>
    </th>;
  }

  return <div className="invoice-list">
    <div className="topbar">
      <h1>Invoices {result && <small className="muted">({result.total})</small>}</h1>
      {can('billing') && <Link to="/freelancer/invoices/new" className="btn">New invoice</Link>}
    </div>
    <div className="card">
      <div className="controls">
        <input type="search" aria-label="Search invoices" placeholder="Invoice number or client" maxLength={100}
          value={params.get('q') || ''} onChange={e => update({ q: e.target.value })}/>
        <select aria-label="Show" value={params.get('view') || params.get('status') || ''} onChange={e => {
          const value = e.target.value;
          update(statuses.includes(value) ? { status: value, view: '' } : { status: '', view: value });
        }}>
          <option value="">All invoices</option>
          <option value="invoiced">Invoiced</option><option value="collected">With payments</option>
          <option value="outstanding">Outstanding</option><option value="overdue">Overdue</option>
          <option value="recurring">Active schedules</option>
          {statuses.map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
        </select>
        <button className="secondary" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}><SlidersHorizontal size={16}/>Filters</button>
        {params.size > 0 && <button className="secondary" onClick={() => setParams({})}>Reset</button>}
      </div>
      {expanded && <div className="controls">{Object.entries(filters).map(([key, label]) =>
        <label key={key}>{label}<input {...(['min', 'max'].includes(key) ? { type: 'number', min: 0, step: '0.01' } : { type: 'date' })}
          value={params.get(key) || ''} onChange={e => update({ [key]: e.target.value })}/></label>)}</div>}
      <select className="mobile-sort" aria-label="Sort invoices" value={sort ? sort + ':' + (asc ? 'asc' : 'desc') : ''}
        onChange={e => { const [sort, order] = e.target.value.split(':'); update({ sort, order }); }}>
        <option value="">Newest first</option>
        {Object.entries(columns).map(([key, label]) => ['asc', 'desc'].map(order =>
          <option key={key + order} value={key + ':' + order}>{label} {order === 'asc' ? '↑' : '↓'}</option>))}
      </select>
      {!!rows.length && <div className="bulk">
        <label><input type="checkbox" checked={selected.length === rows.length} onChange={e => setSelected(e.target.checked ? rows : [])}/> Select page</label>
        {selected.length > 0 && <>
          <span>{selected.length} selected</span>
          <button className="secondary" disabled={busy} onClick={() => exportRows(downloadCsv)}>CSV</button>
          <button className="secondary" disabled={busy} onClick={() => exportRows(downloadPdfs)}>{busy ? 'Preparing…' : 'PDFs (.zip)'}</button>
        </>}
      </div>}
      {error && <p role="alert" className="error-text">{error}</p>}
      {!result && !error && <div className="skeleton" role="status">Loading invoices…</div>}
      {result && !rows.length && <div className="empty">{params.size
        ? <button className="secondary" onClick={() => setParams({})}>No matches. Show all invoices</button>
        : 'Create your first invoice to start tracking payments.'}</div>}
      {!!rows.length && <table>
        <thead><tr><th aria-label="Select"/>{heading('number')}<th>Client</th>{heading('issueDate')}{heading('dueDate')}{heading('total')}{heading('status')}<th aria-label="Duplicate"/></tr></thead>
        <tbody>{rows.map(inv => <tr key={inv._id}>
          <td data-label="Select"><input type="checkbox" aria-label={'Select ' + inv.number} checked={selected.includes(inv)}
            onChange={e => setSelected(e.target.checked ? [...selected, inv] : selected.filter(r => r !== inv))}/></td>
          <td data-label="Number"><Link to={'/freelancer/invoices/' + inv._id}>{inv.number}</Link>
            {inv.nextRun && <small>Next draft {formatDate(inv.nextRun)}</small>}</td>
          <td data-label="Client">{inv.client?.name || '—'}</td>
          <td data-label="Issue date">{formatDate(inv.issueDate)}</td>
          <td data-label="Due date">{formatDate(inv.dueDate)} {inv.isOverdue && <span className="badge overdue">Overdue</span>}</td>
          <td data-label="Total" className="num">{formatMoney(inv.total, inv.currency)}</td>
          <td data-label="Status"><StatusBadge status={inv.status}/></td>
          <td data-label="Duplicate">{can('billing') && <Link className="duplicate" aria-label={'Duplicate ' + inv.number} title="Duplicate invoice"
            to={'/freelancer/invoices/new?copy=' + inv._id}><Copy size={17}/></Link>}</td>
        </tr>)}</tbody>
      </table>}
      {result?.pages > 1 && <div className="bulk">
        <button className="secondary" disabled={page <= 1} onClick={() => update({ page: page - 1 })}>Previous</button>
        <span>Page {page} of {result.pages}</span>
        <button className="secondary" disabled={page >= result.pages} onClick={() => update({ page: page + 1 })}>Next</button>
      </div>}
    </div>
  </div>;
}
