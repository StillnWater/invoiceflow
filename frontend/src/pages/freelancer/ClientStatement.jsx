import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import api from '../../api/client';
import { formatMoney, formatDate } from '../../utils/formatters';

export function ClientStatementPage() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ page, limit: 20 });
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    setData(null);
    setError('');
    api.get(`/clients/${id}/statement?${params}`, { signal: controller.signal })
      .then(res => { setData(res.data); setError(''); })
      .catch(err => {
        if (err.code === 'ERR_CANCELED' || err.name === 'CanceledError') return;
        setData(null);
        setError(err.response?.data?.message || 'Failed to load statement');
      });
    return () => controller.abort();
  }, [id, page, startDate, endDate]);

  return (
    <div>
      <div className="topbar">
        <h1>Statement{data ? ` — ${data.client.name}` : ''}</h1>
        <Link to="/freelancer/clients">← Back to clients</Link>
      </div>

      <div className="card">
        <div className="form-row">
          <div>
            <label htmlFor="from">From</label>
            <input id="from" type="date" value={startDate} onChange={e => { setPage(1); setStartDate(e.target.value); }} />
          </div>
          <div>
            <label htmlFor="to">To</label>
            <input id="to" type="date" value={endDate} onChange={e => { setPage(1); setEndDate(e.target.value); }} />
          </div>
        </div>
        <p className="muted" style={{ marginTop: '0.75rem' }}>
          Dates are interpreted in UTC, so an entry near midnight may appear under a different local date.
        </p>
        {error && <p className="error-text" role="alert">{error}</p>}
        {data && (
          <p className="muted" style={{ marginTop: '0.75rem' }}>
            Closing balance: <strong>{formatMoney(data.closingBalance)}</strong> across {data.total} ledger entries.
          </p>
        )}
      </div>

      {!data && !error && <div className="skeleton" role="status">Loading statement…</div>}
      {data && <div className="card">
        {data.entries.length === 0 ? (
          <div className="empty">No ledger entries in this period.</div>
        ) : (
          <table>
            <thead>
              <tr><th>Date</th><th>Type</th><th>Memo</th><th className="num">Debit</th><th className="num">Credit</th><th className="num">Balance</th></tr>
            </thead>
            <tbody>
              {data.entries.map(e => (
                <tr key={e._id} className={`ledger-row ${e.type}`}>
                  <td data-label="Date">{formatDate(e.createdAt)}</td>
                  <td data-label="Type">{e.type}</td>
                  <td data-label="Memo" className="muted">{e.memo}</td>
                  <td data-label="Debit" className="num">{e.direction === 'DEBIT' ? formatMoney(e.amount) : ''}</td>
                  <td data-label="Credit" className="num">{e.direction === 'CREDIT' ? formatMoney(e.amount) : ''}</td>
                  <td data-label="Balance" className="num"><strong>{formatMoney(e.runningBalance)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>}

      {data && data.pages > 1 && (
        <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center' }}>
          <button className="secondary" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>← Prev</button>
          <span className="muted">Page {page} of {data.pages}</span>
          <button className="secondary" disabled={page >= data.pages} onClick={() => setPage(p => p + 1)}>Next →</button>
        </div>
      )}
    </div>
  );
}