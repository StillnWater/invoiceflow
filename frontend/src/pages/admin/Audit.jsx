import { useEffect, useState } from 'react';
import api from '../../api/client';

export function AuditPage() {
  const [failed, setFailed] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    api.get('/workspace/audit', { params: { failed }, signal: controller.signal })
      .then(res => setData(res.data)).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [failed]);
  if (error) return <p role="alert">Unable to load audit history.</p>;
  if (!data) return <div className="skeleton">Loading activity…</div>;
  return <div className="collections">
    <h1>Audit history</h1>
    <div className="metrics">
      {[['Active accounts', data.active], ['Actions · 24h', data.recent], ['Errors · 24h', data.failed]].map(([label,value]) =>
        <div key={label} className="card metric"><span>{label}</span><strong>{value}</strong></div>)}
    </div>
    <section className="card">
      <div className="panel-head"><h2>Latest 100 authenticated actions</h2>
        <label className="grant"><input type="checkbox" checked={failed} onChange={e => setFailed(e.target.checked)}/>Errors only</label></div>
      {!data.events.length && <p className="empty">No matching activity.</p>}
      {data.events.map(e => <div className="entry" key={e._id}>
        <span>{e.actor?.name} · {e.method} {e.path}<small>Workspace · {e.owner?.name}</small></span>
        <span className={e.status >= 400 ? 'error-text' : ''}>{e.status}<small>{new Date(e.at).toLocaleString()}</small></span>
      </div>)}
    </section>
  </div>;
}
