import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api/client';
import { formatMoney, formatDate } from '../../utils/formatters';
import { StatusBadge } from '../../components/Modal';

export default function FreelancerDashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/analytics/summary')
      .then((res) => setData(res.data))
      .catch((err) => setError(err.response?.data?.message || 'Failed to load dashboard'));
  }, []);

  if (error) return <div className="error-text">{error}</div>;
  if (!data) return <div className="empty">Loading dashboard…</div>;

  const { kpis, monthlyRevenue, statusBreakdown, topClients, overdueInvoices } = data;

  return (
    <div>
      <h1>Dashboard</h1>

      <div className="kpi-row">
        <div className="kpi"><div className="label">Total invoiced</div><div className="value">{formatMoney(kpis.totalInvoiced)}</div></div>
        <div className="kpi"><div className="label">Collected</div><div className="value">{formatMoney(kpis.totalCollected)}</div></div>
        <div className="kpi"><div className="label">Outstanding</div><div className="value">{formatMoney(kpis.outstanding)}</div></div>
        <div className="kpi">
          <div className="label">Overdue</div>
          <div className="value" style={{ color: kpis.overdueCount > 0 ? 'var(--danger)' : undefined }}>
            {formatMoney(kpis.overdueAmount)}{kpis.overdueCount > 0 ? ` (${kpis.overdueCount})` : ''}
          </div>
        </div>
      </div>

      <div className="card">
        <h2>Monthly invoiced vs collected (last 6 months)</h2>
        {monthlyRevenue.every(m => m.invoiced === 0 && m.collected === 0) ? (
          <div className="empty">No activity yet — send your first invoice to see charts.</div>
        ) : (
          <MonthlyBars monthlyRevenue={monthlyRevenue} />
        )}
      </div>

      <div className="card">
        <h2>Status breakdown</h2>
        {statusBreakdown.length === 0 ? (
          <div className="empty">No invoices yet.</div>
        ) : (
          <ul style={{ listStyle: 'none' }}>
            {statusBreakdown.map(s => (
              <li key={s.status} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.4rem 0' }}>
                <StatusBadge status={s.status} />
                <span>{s.count} · {formatMoney(s.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="card">
        <h2>Overdue invoices</h2>
        {overdueInvoices.length === 0 ? (
          <div className="empty">Nothing overdue. 🎉</div>
        ) : (
          <table>
            <thead><tr><th>Invoice</th><th>Due</th><th className="num">Balance</th><th className="num">Days overdue</th></tr></thead>
            <tbody>
              {overdueInvoices.map(o => (
                <tr key={o.invoiceId}>
                  <td><Link to={`/freelancer/invoices/${o.invoiceId}`}>{o.number}</Link></td>
                  <td>{formatDate(o.dueDate)}</td>
                  <td className="num">{formatMoney(o.balance)}</td>
                  <td className="num" style={{ color: 'var(--danger)' }}>{o.daysOverdue}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2>Top clients</h2>
        {topClients.length === 0 ? (
          <div className="empty">No client activity yet.</div>
        ) : (
          <table>
            <thead><tr><th>Client</th><th className="num">Invoiced</th><th className="num">Outstanding</th></tr></thead>
            <tbody>
              {topClients.map(c => (
                <tr key={c.clientId}>
                  <td>{c.name}</td>
                  <td className="num">{formatMoney(c.invoiced)}</td>
                  <td className="num">{formatMoney(c.outstanding)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/* Simple dependency-free bar chart */
function MonthlyBars({ monthlyRevenue }) {
  const max = Math.max(1, ...monthlyRevenue.flatMap(m => [m.invoiced, m.collected]));
  return (
    <div>
      {monthlyRevenue.map(m => (
        <div key={m.month} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem' }}>
          <span style={{ width: '70px', color: 'var(--text-dim)', fontSize: '0.85rem' }}>{m.month}</span>
          <div style={{ flex: 1 }}>
            <div style={{ background: 'var(--primary)', height: '14px', width: `${(m.invoiced / max) * 100}%`, borderRadius: 4, minWidth: m.invoiced > 0 ? 4 : 0 }} />
            <div style={{ background: 'var(--success)', height: '14px', width: `${(m.collected / max) * 100}%`, borderRadius: 4, minWidth: m.collected > 0 ? 4 : 0, marginTop: 2 }} />
          </div>
          <span className="muted" style={{ fontSize: '0.8rem', width: '170px', textAlign: 'right' }}>
            {formatMoney(m.invoiced)} / {formatMoney(m.collected)}
          </span>
        </div>
      ))}
      <div className="muted" style={{ fontSize: '0.8rem', marginTop: '0.5rem' }}>
        <span style={{ color: 'var(--primary)' }}>■</span> invoiced&nbsp;&nbsp;
        <span style={{ color: 'var(--success)' }}>■</span> collected
      </div>
    </div>
  );
}