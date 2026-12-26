import { formatMoney } from '../utils/formatters';

export function GstForm({ form, change }) {
  const g = form.gst;
  if (form.currency !== 'INR') return null;
  const fields = [
    ['supplierId', 'Supplier GSTIN'], ['buyerId', 'Recipient GSTIN (optional)'],
    ['supplierAddress', 'Supplier address'], ['buyerAddress', 'Billing address'],
    ['place', 'Place of supply (state and code)'], ['code', 'HSN / SAC'],
  ];
  return <section className="card">
    <label className="gst-toggle"><input type="checkbox" checked={!!g}
      onChange={e => change({ gst: e.target.checked ? { mode: 'local' } : null })}/> GST tax invoice</label>
    {g && <>
      <p className="muted">Single rate and classification for all items. Regular supplies only, without reverse charge.</p>
      <label>Tax treatment
        <select value={g.mode} onChange={e => change({ gst: { ...g, mode: e.target.value } })}>
          <option value="local">Intra-state · CGST + SGST</option>
          <option value="interstate">Inter-state · IGST</option>
        </select>
      </label>
      {fields.map(([key, label]) => <label key={key}>{label}
        <input required={key !== 'buyerId'} value={g[key] || ''} maxLength={key.endsWith('Id') ? 15 : 200}
          pattern={key === 'code' ? '([0-9]{4}|[0-9]{6}|[0-9]{8})' : key.endsWith('Id') ? '[0-9]{2}[A-Z0-9]{13}' : undefined}
          onChange={e => change({ gst: { ...g, [key]: key.endsWith('Id') ? e.target.value.toUpperCase() : e.target.value } })}/>
      </label>)}
    </>}
  </section>;
}

export function GstSummary({ invoice }) {
  const { gst, taxAmount, taxRate, subtotal, discountAmount } = invoice;
  if (!gst) return null;
  const half = Math.round(taxAmount / 2);
  return <div className="gst-summary">
    <div>Supplier GSTIN · {gst.supplierId}</div>
    <div>{gst.supplierAddress}</div>
    <div>Buyer GSTIN · {gst.buyerId || 'Unregistered'}</div>
    <div>{gst.buyerAddress}</div>
    <div>Place of supply · {gst.place}</div>
    <div>HSN/SAC · {gst.code}</div>
    <div>Taxable value · {formatMoney(subtotal - discountAmount, 'INR')}</div>
    {gst.mode === 'local' ? <>
      <div>CGST ({taxRate / 2}%) · {formatMoney(half, 'INR')}</div>
      <div>SGST ({taxRate / 2}%) · {formatMoney(taxAmount - half, 'INR')}</div>
    </> : <div>IGST ({taxRate}%) · {formatMoney(taxAmount, 'INR')}</div>}
  </div>;
}
