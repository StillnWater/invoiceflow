import { Widgets } from '../../components/Widgets';
import { useWorkspace } from '../../context/Workspace';
import { selectedCurrency } from '../../utils/currency';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, CircleCheck, Clock3, FileText, Plus, TriangleAlert, UserPlus } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import api from '../../api/client';
import { formatDate, fromPaise } from '../../utils/formatters';
import { StatusBadge } from '../../components/Modal';

const invoices = '/freelancer/invoices';
function money(value) {
  const code = selectedCurrency();
  return (code === 'INR' ? '₹' : code + ' ') + fromPaise(value).toLocaleString('en-IN', { minimumFractionDigits: value % 100 ? 2 : 0 });
}
const compact = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });
const colors = { PAID: '#0da487', SENT: '#6366f1', PARTIALLY_PAID: '#eea832', VOID: '#94a3b8' };
const labels = { PAID: 'Paid', SENT: 'Sent', PARTIALLY_PAID: 'Partially paid', VOID: 'Void' };
const metrics = [
  ['totalInvoiced', 'Total invoiced', 'invoiced', FileText],
  ['totalCollected', 'Collected', 'collected', CircleCheck],
  ['outstanding', 'Outstanding', 'outstanding', Clock3],
  ['overdueAmount', 'Overdue', 'overdue', TriangleAlert],
];

function Revenue({ history }) {
  const [months, setMonths] = useState(6);
  const current = history.slice(-months);
  const previous = history.slice(-2 * months, -months);
  const series = current.map(row => ({
    ...row, date: new Date(row.month + '-01T12:00:00').toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }),
  }));
  const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
  return <section className="card revenue">
    <div className="panel-head">
      <h2>Revenue overview</h2>
      <select aria-label="Revenue period" value={months} onChange={e => setMonths(Number(e.target.value))}>
        {[3, 6, 12].map(n => <option key={n} value={n}>Last {n} months</option>)}
      </select>
    </div>
    <div className="comparisons">
      {['invoiced', 'collected'].map(key => {
        const total = sum(current, key);
        const prior = sum(previous, key);
        const delta = total - prior;
        return <div key={key}>
          <span><i style={{ background: 'var(--' + key + ')' }} />{key}</span>
          <strong>{money(total)}</strong>
          <small>{delta > 0 ? '+' : delta < 0 ? '−' : ''}{prior > 0 ? Math.abs(100 * delta / prior).toFixed(1) + '%' : money(Math.abs(delta))} vs prior {months} mo</small>
        </div>;
      })}
    </div>
    {current.every(r => !r.invoiced && !r.collected)
      ? <div className="empty">No revenue activity for this period.</div>
      : <ResponsiveContainer width="100%" height={176} minWidth={0}>
        <AreaChart data={series} margin={{ left: 0, right: 14, top: 10, bottom: 0 }}>
          <defs>
            {['invoiced', 'collected'].map(key => <linearGradient key={key} id={key} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={'var(--' + key + ')'} stopOpacity={0.22}/>
              <stop offset="100%" stopColor={'var(--' + key + ')'} stopOpacity={0.01}/>
            </linearGradient>)}
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="4 4"/>
          <XAxis dataKey="date" tickFormatter={date => date.slice(0, 3)} minTickGap={13} tickMargin={9} stroke="var(--text-dim)" axisLine={false} tickLine={false}/>
          <YAxis width={55} domain={['auto', 'auto']} tickFormatter={v => (selectedCurrency() === 'INR' ? '₹' : '') + compact.format(fromPaise(v))} stroke="var(--text-dim)" axisLine={false} tickLine={false}/>
          <Tooltip formatter={money} contentStyle={{ background: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 10 }} />
          {['invoiced', 'collected'].map(key => <Area key={key} dataKey={key} name={key === 'invoiced' ? 'Invoiced' : 'Collected'}
            type="monotone" strokeWidth={2.5} stroke={'var(--' + key + ')'} fill={'url(#' + key + ')'} isAnimationActive={false}/>)}
        </AreaChart>
      </ResponsiveContainer>}
    <details><summary>Monthly figures</summary>
      {series.map(row => <p key={row.month}>{row.date} · {money(row.invoiced)} invoiced · {money(row.collected)} collected</p>)}
    </details>
  </section>;
}

function Breakdown({ rows }) {
  const count = rows.reduce((n, row) => n + row.count, 0);
  let angle = 0;
  const stops = rows.map(row => {
    const start = angle;
    angle += 360 * row.count / count;
    return colors[row.status] + ' ' + start + 'deg ' + angle + 'deg';
  });
  return <section className="card breakdown">
    <h2>Invoice status</h2>
    <div className="ring" style={{ background: count ? 'conic-gradient(' + stops.join(',') + ')' : 'var(--border)' }}>
      <div><strong>{count}</strong>Issued</div>
    </div>
    {!count && <p className="muted">Send your first invoice to see its status.</p>}
    {rows.map(r => <Link key={r.status} to={invoices + '?status=' + r.status}>
      <i style={{ background: colors[r.status] }}/>{labels[r.status]} ({r.count}) <strong>{money(r.amount)}</strong>
    </Link>)}
  </section>;
}

function Activity({ data }) {
  const [payments, setPayments] = useState(false);
  const rows = payments ? data.recentPayments : data.recentInvoices;
  return <section className="card">
    <div className="panel-head">
      <h2>Recent activity</h2>
      <div className="switch">{['Invoices', 'Payments'].map((title, i) =>
        <button key={title} aria-pressed={payments === Boolean(i)} onClick={() => setPayments(Boolean(i))}>{title}</button>)}</div>
    </div>
    {!rows.length && <p className="empty">{payments ? 'Recorded payments will appear here.' : 'Create an invoice to get started.'}</p>}
    {rows.map(r => {
      const invoice = payments ? r.invoice : r;
      return <Link className="entry" key={r._id} to={invoice ? invoices + '/' + invoice._id : invoices}>
        <span>{r.client?.name}<small>{invoice?.number} · {formatDate(r.createdAt)}</small></span>
        <span>{money(payments ? r.amount : r.total)}<small>{payments ? r.payment?.status === 'REVERSED' ? 'Reversed' : 'Payment' : <StatusBadge status={r.status}/>}</small></span>
      </Link>;
    })}
  </section>;
}

export default function FreelancerDashboard() {
  const { can, hidden } = useWorkspace();
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api.get('/analytics/summary?months=24', { signal: controller.signal })
      .then(res => setData(res.data))
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, []);
  if (error) return <div role="alert">Couldn’t load dashboard. <button onClick={() => location.reload()}>Retry</button></div>;
  if (!data) return <div className="skeleton" role="status">Loading dashboard…</div>;
  const { kpis, monthlyRevenue, statusBreakdown, topClients, overdueInvoices, upcomingInvoices } = data;
  return <div className="dashboard">
    <div className="topbar">
      <h1>Dashboard</h1>
      <div className="actions">
          <Widgets/>
          {can('clients') && <Link className="btn outline" to="/freelancer/clients?add=1"><UserPlus size={17}/>Add client</Link>}
          {can('billing') && <Link className="btn" to={invoices + '/new'}><Plus size={18}/>New invoice</Link>}
      </div>
    </div>
    {!hidden.includes('metrics') && <div className="metrics">
      {metrics.map(([key, title, view, Icon]) =>
        <Link key={key} className={'card metric ' + view} to={invoices + '?view=' + view}>
          <span><Icon size={17}/>{title}<ArrowUpRight size={15}/></span>
          <strong>{money(kpis[key])}</strong>
          <small>{key === 'overdueAmount' ? kpis.overdueCount + ' past due' : key === 'outstanding' ? 'Unpaid balance' : 'All time'}</small>
        </Link>)}
    </div>}
    <div className="panels">
      {!hidden.includes('revenue') && <Revenue history={monthlyRevenue}/>}
      {!hidden.includes('status') && <Breakdown rows={statusBreakdown.slice().sort((a,b) => b.count - a.count)}/>}
      {!hidden.includes('activity') && <Activity data={data}/>}
      {!hidden.includes('reminders') && <section className="card reminders">
        <h2>Payment reminders</h2>
        {[overdueInvoices, upcomingInvoices].map((items, i) => <div key={i}>
          <h3 className={i ? '' : 'late'}>{i ? 'Upcoming' : 'Overdue'} ({items.length})</h3>
          {!items.length && <small>Nothing {i ? 'upcoming' : 'past due'}</small>}
          {items.map(r => <Link className="entry" key={r.invoiceId} to={invoices + '/' + r.invoiceId}>
            <span>{r.name}<small>{r.number}</small></span>
            <span>{money(r.balance)}<small className={i ? '' : 'late'}>Due {formatDate(r.dueDate)}</small></span>
          </Link>)}
        </div>)}
      </section>}
      {!hidden.includes('clients') && <section className="card clients">
        <h2>Top clients</h2>
        {!topClients.length && <p className="empty">Client totals appear after you send an invoice.</p>}
        {topClients.map(c => <Link className="entry" key={c.clientId} to={'/freelancer/clients/' + c.clientId}>
          <span>{c.name}</span><span>{money(c.invoiced)} invoiced<small>{money(c.outstanding)} outstanding</small></span>
        </Link>)}
      </section>}
    </div>
  </div>;
}
