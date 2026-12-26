import { GstSummary } from '../../components/Gst';
import { formatMoney, lineAmountPaise } from '../../utils/formatters';

export function InvoicePreview({ form, client, user }) {
  const money = v => formatMoney(v, form.currency);
  const subtotal = form.items.reduce((sum, item) => sum + lineAmountPaise(item.quantity, item.unitPrice), 0);
  const discount = Math.round(subtotal * form.discountRate / 100);
  const tax = Math.round((subtotal - discount) * form.taxRate / 100);
  return <aside className="preview">
    <h2>Live preview</h2>
    <article className={'paper ' + form.template}>
      <header>
        {form.logo && <img src={form.logo} alt="Business logo"/>}
        <div><strong>{form.gst ? 'TAX INVOICE' : 'INVOICE'}</strong><br/>{form.number || 'Draft'}</div>
      </header>
      <small>FROM</small><b>{user.name}</b>{user.email}
      <small>BILL TO</small><b>{client?.name || 'Choose a client'}</b>{client?.email}
      <p>Due {form.dueDate || '—'}</p>
      {form.items.map((item, i) => <div className="paper-row" key={i}>
        <span>{item.description || 'Item ' + (i + 1)} × {item.quantity}</span>
        <span>{money(lineAmountPaise(item.quantity, item.unitPrice))}</span>
      </div>)}
      <hr/>
      <div className="paper-row">Subtotal <span>{money(subtotal)}</span></div>
      {!!discount && <div className="paper-row">Discount ({form.discountRate}%) <span>−{money(discount)}</span></div>}
      {form.gst ? <GstSummary invoice={{ ...form, taxAmount: tax, subtotal, discountAmount: discount }}/> : <div className="paper-row">Tax ({form.taxRate || 0}%) <span>{money(tax)}</span></div>}
      <strong className="paper-row">Total <span>{money(subtotal - discount + tax)}</span></strong>
      {form.terms && <p>Payment terms: {form.terms}</p>}
      {form.notes && <p>{form.notes}</p>}
      {form.signature && <><img src={form.signature} alt="Signature"/><small>Authorised signature</small></>}
    </article>
  </aside>;
}

async function resize(file) {
  if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 5000000) throw Error('Use a PNG or JPEG up to 5 MB.');
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 600 / image.width, 260 / image.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas.toDataURL('image/jpeg', 0.82);
}

export function Branding({ form, change, setError, setUploading }) {
  async function upload(event, key) {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';
    setUploading(true);
    try { change({ [key]: await resize(file) }); setError(''); }
    catch (err) { setError(err.message); }
    finally { setUploading(false); }
  }
  return <section className="card">
    <h2>Design & branding</h2>
    <label htmlFor="template">PDF template</label>
    <select id="template" value={form.template} onChange={e => change({ template: e.target.value })}>
      {['Classic', 'Indigo', 'Forest'].map(t => <option key={t}>{t}</option>)}
    </select>
    {['logo', 'signature'].map(key => <div key={key}>
      <label htmlFor={key}>{key === 'logo' ? 'Business logo' : 'Signature'} · PNG or JPEG</label>
      <input type="file" id={key} accept="image/png,image/jpeg" onChange={e => upload(e, key)}/>
      {form[key] && <button type="button" className="secondary" onClick={() => change({ [key]: '' })}>Remove {key}</button>}
    </div>)}
  </section>;
}
