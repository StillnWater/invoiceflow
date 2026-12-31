import { useEffect, useRef, useState } from 'react';
import { BarChart, Bar, CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { Link } from 'react-router-dom';
import api from '../../api/client';
import { formatMoney, fromPaise } from '../../utils/formatters';
import { exportTable } from './invoiceExports';

const fields = ['revenue', 'tax', 'collected', 'expenses', 'profit'];
const titles = ['Revenue', 'Tax billed', 'Collected', 'Expenses', 'Profit / loss'];
const now = new Date().toISOString().slice(0, 7);
// Months the yearly selector (1900-2099) and the reports API can represent.
const isSupportedMonth = value =>
  /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && value >= '1900-01' && value <= '2099-12';

function exportReport(data) {
  const values = row => fields.map(key => fromPaise(row[key]));
  exportTable([
    ['Period', data.period, 'Currency', data.currency],
    ['Month', ...titles], ...data.rows.map(r => [r.month, ...values(r)]), ['Total', ...values(data.totals)],
    [], ['Category', 'Expense'], ...data.categories.map(([k,v]) => [k,fromPaise(v)]),
    [], ['Receivables as of', data.asOf], ['Client', ...data.bands, 'Total'],
    ...data.ageing.map(r => [r.name, ...r.amounts.map(fromPaise), fromPaise(r.total)]),
    [], ['Forecast from','Through','Due','Estimated spend','Projected net'],
    ...data.forecast.map(f => [f.from, f.to, fromPaise(f.incoming), fromPaise(f.outgoing), fromPaise(f.incoming - f.outgoing)]),
    ['Due dates exclude overdue balances. Spend uses the prior 90 days. Revenue excludes invoice tax.'],
  ], 'InvoiceFlow-' + data.period + '-' + data.currency + '.csv');
}

function ReportTable({ headers, rows }) {
  return <table><thead><tr>{headers.map(h => <th key={h}>{h}</th>)}</tr></thead>
    <tbody>{rows.map(([label, ...values], i) => <tr key={i}>
      <td data-label={headers[0]}>{label}</td>
      {values.map((amount, index) => <td key={index} data-label={headers[index + 1]} className={amount < 0 ? 'negative' : ''}>
        {formatMoney(amount)}
      </td>)}
    </tr>)}</tbody></table>;
}

function AnnualChart({ rows }) {
  if (!rows.some(r => r.revenue || r.expenses)) return null;
  const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
  return <div className="annual-chart">
    <div className="chart-key"><span>Revenue</span><span>Expenses</span></div>
    <ResponsiveContainer width="100%" height={200} minWidth={0}>
      <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="4 4"/>
        <XAxis dataKey="month" stroke="var(--text-dim)" axisLine={false} tickLine={false}
          tickFormatter={m => new Date(m + '-01T12:00:00').toLocaleDateString('en', { month: 'short' })}/>
        <YAxis width={50} stroke="var(--text-dim)" axisLine={false} tickLine={false}
          tickFormatter={n => compact.format(fromPaise(n))}/>
        <Tooltip formatter={amount => formatMoney(amount)} cursor={{ fill: 'var(--surface-subtle)' }}
          contentStyle={{ background: 'var(--surface)', borderColor: 'var(--border)', borderRadius: 10 }}/>
        <Bar dataKey="revenue" name="Revenue" fill="var(--invoiced)" radius={[4,4,0,0]} isAnimationActive={false}/>
        <Bar dataKey="expenses" name="Expenses" fill="#db8731" radius={[4,4,0,0]} isAnimationActive={false}/>
      </BarChart>
    </ResponsiveContainer>
  </div>;
}

export default function Reports() {
  const [month, setMonth] = useState(now);
  const lastValidMonth = useRef(now);
  const [annual, setAnnual] = useState(true);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const period = annual ? month.slice(0,4) : month;
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError('');
    if (!period) return;
    api.get('/finance/reports', { params: { period }, signal: controller.signal })
      .then(res => setData(res.data))
      .catch(err => { if (!controller.signal.aborted) setError(err.response?.data?.message || 'Report unavailable'); });
    return () => controller.abort();
  }, [period]);
  const changeMonth = value => {
    // Only cache months the yearly selector can represent. A typed month
    // outside 1900-01..2099-12 must not become the value restored when
    // the month input is cleared and Yearly is selected again.
    if (isSupportedMonth(value)) lastValidMonth.current = value;
    setMonth(value);
  };
  const changeAnnual = value => {
    // Clearing the month input leaves month empty, and a typed month such
    // as 2100-01 is outside the yearly selector's range. Either way,
    // restoring the last supported month when entering Yearly keeps the
    // visible year and the requested period in sync, instead of showing
    // 2099 while requesting (and being rejected for) 2100.
    if (value && !isSupportedMonth(month)) setMonth(lastValidMonth.current);
    setAnnual(value);
  };
  return <div className="finance collections">
    <div className="topbar">
      <h1>Financial reports</h1>
      <div className="actions">
        <button className="secondary" disabled={!data} onClick={() => window.print()}>Print / PDF</button>
        <button disabled={!data} onClick={() => exportReport(data)}>Export CSV</button>
      </div>
    </div>
    <div className="bulk period">
      <div className="switch">{['Yearly', 'Monthly'].map((name,i) =>
        <button key={name} aria-pressed={annual === !i} onClick={() => changeAnnual(!i)}>{name}</button>)}</div>
      {annual ? <select aria-label="Report year" value={month.slice(0,4)} onChange={e => changeMonth(e.target.value + '-' + (month.slice(5) || '01'))}>
        {Array.from({ length: 200 }, (_,i) => <option key={i}>{2099-i}</option>)}
      </select> : <input aria-label="Report month" type="month" value={month} min="1900-01" max="2099-12" onChange={e => changeMonth(e.target.value)}/>}
    </div>
    {error && <p role="alert">{error}</p>}
    {!period && <p>Choose a reporting period.</p>}
    {!data && !error && period && <div className="skeleton">Preparing report…</div>}
    {data && <>
      <h2>Profit and loss · {data.period} · {data.currency}</h2>
      <div className="metrics">
        {[0,3,4].map(i => <div className="card metric" key={i}><span>{titles[i]}</span>
          <strong className={data.totals[fields[i]] < 0 ? 'negative' : ''}>{formatMoney(data.totals[fields[i]])}</strong>
        </div>)}
      </div>
      <section className="card">
        <h2>Monthly breakdown</h2>
        <p className="muted">Revenue uses posted charges less tax and reversals. Profit subtracts expenses paid. Collections include tax. Dates use UTC.</p>
        {annual && <AnnualChart rows={data.rows}/>}
        <ReportTable headers={['Month', ...titles]} rows={[...data.rows, ...(annual ? [{ month: 'Total', ...data.totals }] : [])]
          .map(r => [r.month, ...fields.map(k => r[k])])}/>
        {data.categories.length > 0 && <div className="bulk">{data.categories.map(([k,v]) => <span key={k}>{k} · {formatMoney(v)}</span>)}</div>}
      </section>
      <section className="card">
        <h2>90-day cash flow forecast · {data.asOf}</h2>
        <p className="muted">Assumes open invoices are paid on time. Overdue amounts are excluded. Estimated spending per 30 days is one third of the previous 90 days’ expenses.</p>
        <ReportTable headers={['Window','Due','Estimated spend','Projected net']} rows={data.forecast.map(f =>
          [f.from + ' – ' + f.to, f.incoming, f.outgoing, f.incoming - f.outgoing])}/>
      </section>
      <section className="card">
        <h2>Receivables ageing · {data.asOf}</h2>
        <p className="muted">Current balances by days past due, independent of the reporting period.</p>
        {data.ageing.length ? <ReportTable headers={['Client', ...data.bands,'Total']} rows={data.ageing.map(r =>
          [<Link to={'/freelancer/clients/' + r.id}>{r.name}</Link>, ...r.amounts, r.total])}/> :
          <p className="empty">No open balances in this currency.</p>}
      </section>
    </>}
  </div>;
}
