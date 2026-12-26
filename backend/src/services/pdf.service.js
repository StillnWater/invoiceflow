import { paymentOptions } from './checkout.js';
import PDFDocument from 'pdfkit';
import { fromPaise, toPaise } from '../utils/money.js';

export const generateInvoicePdf = async (invoice, payments, freelancer) => {
  const doc = new PDFDocument({ margin: 50, size: 'A4' });

  const currency = invoice.currency || 'INR';
  const fmt = (paise) => `${currency} ${fromPaise(paise).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

  const accent = { Indigo: '#4f46e5', Forest: '#06755e' }[invoice.template] || '#111827';
  doc.rect(0, 0, 596, 9).fill(accent);
  const align = invoice.template === 'Forest' ? 'left' : 'right';
  if (invoice.template === 'Indigo') doc.rect(40, 36, 515, 99).fill('#eeedff');
  if (invoice.logo) doc.image(invoice.logo, align === 'left' ? 390 : 50, 45, { fit: [155, 70], align: align === 'left' ? 'right' : 'left' });
  // Header
  doc.fontSize(24).fillColor(accent).text(invoice.gst ? 'TAX INVOICE' : 'INVOICE', { align });
  doc.fontSize(12).fillColor('#6b7280').text(invoice.number, { align });
  doc.moveDown();

  // Status stamp
  const statusColors = {
    PAID: '#16a34a',
    VOID: '#dc2626',
    SENT: '#2563eb',
    PARTIALLY_PAID: '#d97706',
    DRAFT: '#6b7280',
  };
  doc.fontSize(14).fillColor(statusColors[invoice.status] || '#111827')
    .text(invoice.status.replace('_', ' '), { align });
  doc.moveDown(2);

  // From / To

  doc.fontSize(10).fillColor('#6b7280').text('FROM');
  doc.fontSize(12).fillColor('#111827').text(invoice.seller?.name || freelancer.name);
  doc.fontSize(10).fillColor('#374151').text(freelancer.email || '');
  if (invoice.seller?.phone) doc.text(invoice.seller.phone);
  if (invoice.seller?.address) doc.text(invoice.seller.address);
  doc.moveDown();

  doc.fontSize(10).fillColor('#6b7280').text('BILL TO');
  doc.fontSize(12).fillColor('#111827').text(invoice.client.name);
  doc.fontSize(10).fillColor('#374151')
    .text(invoice.client.company || '')
    .text(invoice.client.email || '');
  doc.moveDown();

  if (invoice.gst) {
    const g = invoice.gst;
    doc.fontSize(9).fillColor('#374151')
      .text('Supplier GSTIN: ' + g.supplierId + ' | ' + g.supplierAddress)
      .text('Recipient GSTIN: ' + (g.buyerId || 'Unregistered') + ' | ' + g.buyerAddress)
      .text('Place of supply: ' + g.place + ' | HSN/SAC: ' + g.code + ' | Reverse charge: No')
      .moveDown();
  }
  // Dates
  doc.fontSize(10).fillColor('#374151')
    .text(`Issue date: ${new Date(invoice.issueDate).toLocaleDateString('en-IN')}`)
    .text(`Due date: ${new Date(invoice.dueDate).toLocaleDateString('en-IN')}`);
  doc.moveDown(2);

  const ensureSpace = height => {
    if (doc.y + height > doc.page.height - 55) doc.addPage();
  };
  function row(values, size = 10) {
    const widths = [195, 48, 111, 117];
    doc.fontSize(size);
    const height = Math.max(...values.map((v, i) => doc.heightOfString(v, { width: widths[i] })));
    ensureSpace(height + 8);
    const y = doc.y;
    let x = 50;
    values.forEach((value, i) => {
      if (value) doc.text(value, x, y, { width: widths[i], align: i ? 'right' : 'left' });
      x += widths[i] + 8;
    });
    doc.x = 50;
    doc.y = y + height + 8;
  }
  doc.fillColor(accent);
  row(['DESCRIPTION', 'QTY', 'UNIT PRICE', 'AMOUNT']);
  doc.fillColor('#111827');
  for (const item of invoice.items) {
    const price = toPaise(item.unitPrice);
    row([item.description, String(item.quantity), fmt(price), fmt(Math.round(item.quantity * price))]);
  }
  ensureSpace(158);
  doc.moveTo(50, doc.y).lineTo(545, doc.y).strokeColor(accent).stroke();
  doc.moveDown();
  row(['', '', 'Subtotal', fmt(invoice.subtotal)]);
  if (invoice.discountRate) row(['', '', 'Discount (' + invoice.discountRate + '%)', '-' + fmt(invoice.discountAmount)]);
  if (invoice.gst) row(['', '', 'Taxable value', fmt(invoice.subtotal - invoice.discountAmount)]);
  if (invoice.gst?.mode === 'local') {
    const central = Math.round(invoice.taxAmount / 2);
    row(['', '', 'CGST (' + invoice.taxRate / 2 + '%)', fmt(central)]);
    row(['', '', 'SGST (' + invoice.taxRate / 2 + '%)', fmt(invoice.taxAmount - central)]);
  } else {
    row(['', '', (invoice.gst ? 'IGST' : 'Tax') + ' (' + invoice.taxRate + '%)', fmt(invoice.taxAmount)]);
  }
  doc.fillColor(accent);
  row(['', '', 'TOTAL', fmt(invoice.total)], 12);
  doc.fillColor('#374151').fontSize(10);
  if (invoice.terms) doc.text('Payment terms: ' + invoice.terms, 50, doc.y, { width: 495 }).moveDown();
  if (invoice.notes) doc.text('Notes: ' + invoice.notes, 50, doc.y, { width: 495 }).moveDown();
  if (invoice.signature) {
    ensureSpace(75);
    doc.image(invoice.signature, 50, doc.y, { fit: [145, 50] });
    doc.text('Authorised signature', 50, doc.y + 52).moveDown();
  }
  const completed = payments.filter(p => p.status === 'COMPLETED');
  if (completed.length) {
    ensureSpace(45);
    doc.fillColor(accent).text('Payment history').moveDown();
    for (const p of completed) {
      doc.fontSize(9).fillColor('#374151').text(
        `${new Date(p.paidOn).toLocaleDateString('en-IN')}  ${fmt(p.amount)}  via ${p.method}${p.reference ? ' (ref: ' + p.reference + ')' : ''}`
      );
    }
  }

  const balance = invoice.total - completed.reduce((sum, p) => sum + p.amount, 0);
  const options = await paymentOptions(invoice, balance);
  if (options.qr) {
    ensureSpace(170);
    doc.image(options.qr, 50, doc.y, { width: 120 });
    doc.fontSize(10).text('UPI: ' + options.upi + '  |  Balance at download: ' + fmt(balance), 50, doc.y + 122);
  }
  doc.end();
  return doc;
};
