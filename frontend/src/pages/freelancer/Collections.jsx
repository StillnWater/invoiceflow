import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api from '../../api/client';
import { Receipt } from '../../components/InvoiceActivity';
import { StatusBadge } from '../../components/Modal';
import { formatDate, formatMoney, statusLabel } from '../../utils/formatters';

export function Collections() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('ALL');
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError('');
    setSearch('');
    setFilter('ALL');
    api.get(id ? '/clients/' + id + '/profile' : '/payments', { signal: controller.signal })
      .then(res => { if (!controller.signal.aborted) setData(res.data); })
      .catch(() => { if (!controller.signal.aborted) setError('Unable to load payment history.'); });
    return () => controller.abort();
  }, [id]);
  if (error) return <div className="error-text" role="alert">{error}</div>;
  if (!data) return <div className="skeleton" role="status">Loading payments…</div>;
  const { client, invoices, payments, months } = data;
  const lookup = new Map(invoices.map(i => [i._id, i]));
  const rows = payments.filter(p => {
    const inv = lookup.get(p.invoice);
    return (filter === 'ALL' || p.status === filter) &&
      [inv?.client?.name, inv?.number, p.reference, p.method].join(' ').toLowerCase().includes(search.trim().toLowerCase());
  });
  const recent = Object.keys(months).sort().reverse().slice(0, 6);
  const peak = Math.max(1, ...recent.map(m => Math.abs(months[m].collected)));
  return <div className="collections">
    <div className="topbar"><h1>{client ? client.name : 'Payments'}</h1>
      {client ? <Link className="btn" to={'/freelancer/clients/' + id + '/statement'}>View statement</Link>
        : <Link className="btn" to="/freelancer/invoices?view=outstanding">View outstanding invoices</Link>}
    </div>
    {client && <section className="card contact-line">
      <strong>{client.company || 'Client details'}</strong>
      <a href={'mailto:' + client.email}>{client.email}</a>
      <span>{client.phone}</span><span>{client.address}</span>
      <span className="muted">{client.archived ? 'Archived' : client.user ? 'Portal enabled' : 'No portal login'}</span>
    </section>}
    <div className="metrics">
      {[['Invoiced', data.invoiced], ['Collected', data.collected], ['Outstanding', data.outstanding]].map(([label, amount]) =>
        <div className="metric card" key={label}><span>{label}</span><strong>{formatMoney(amount)}</strong></div>)}
    </div>
    {client && recent.length > 0 && <section className="card"><h2>Client revenue</h2>
      <p className="muted">Last six active months · bars show net collections</p>
      {recent.map(m => <div className="revenue-line" key={m}>
        <strong>{new Date(m + '-01T12:00:00').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</strong>
        <span>{formatMoney(months[m].invoiced)} invoiced</span>
        <div><span>{formatMoney(months[m].collected)} collected</span>
          <div className="collection-bar" style={{ width: Math.abs(months[m].collected) / peak * 100 + '%', background: months[m].collected < 0 ? 'var(--danger)' : 'var(--collected)' }}/></div>
      </div>)}
    </section>}
    <section className="card">
      <h2>Payment history</h2>
      <div className="controls"><input type="search" aria-label="Search payments" value={search} placeholder="Client, invoice, method or reference" onChange={e => setSearch(e.target.value)}/>
        <select aria-label="Payment status" value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="ALL">All payments</option><option value="COMPLETED">Completed</option><option value="REVERSED">Reversed</option>
        </select></div>
      {!rows.length ? <p className="empty">{payments.length ? 'No matching payments.' : 'No payments recorded yet.'}</p> :
        <table><thead><tr><th>Invoice</th><th>Paid on</th><th>Method</th><th>Amount</th><th>Receipt</th></tr></thead>
          <tbody>{rows.map(p => {
            const inv = lookup.get(p.invoice);
            return <tr key={p._id}>
              <td data-label="Invoice"><Link to={'/freelancer/invoices/' + inv._id}>{inv.number}</Link>
                {!id && inv.client && <small><Link to={'/freelancer/clients/' + inv.client._id}>{inv.client.name}</Link></small>}</td>
              <td data-label="Paid on">{formatDate(p.paidOn)}</td>
              <td data-label="Method">{statusLabel(p.method)}<small>{p.reference}</small></td>
              <td data-label="Amount">{formatMoney(p.amount, inv.currency)}</td>
              <td data-label="Receipt">{p.status === 'REVERSED' ? <span className="badge VOID">Reversed</span> : <Receipt payment={p}/>}</td>
            </tr>;
          })}</tbody></table>}
    </section>
    {client && <section className="card"><h2>Invoices</h2>
      {!invoices.length && <p className="empty">No invoices yet.</p>}
      {invoices.map(i => <Link className="entry" key={i._id} to={'/freelancer/invoices/' + i._id}>
        <span>{i.number}<small>Due {formatDate(i.dueDate)}</small></span><StatusBadge status={i.status}/>
        <span>{formatMoney(i.total, i.currency)}<small>{formatMoney(i.balance, i.currency)} outstanding</small></span>
      </Link>)}
    </section>}
  </div>;
}
