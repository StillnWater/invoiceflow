import PDFDocument from 'pdfkit';
import { fromPaise, toPaise } from '../utils/money.js';

export const generateInvoicePdf = async (invoice, payments, freelancer) => {
  const doc = new PDFDocument({ margin: 50, size: 'A4' });

  const currency = invoice.currency || 'INR';
  const fmt = (paise) => `${currency} ${fromPaise(paise).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

  // Header
  doc.fontSize(24).fillColor('#111827').text('INVOICE', { align: 'right' });
  doc.fontSize(12).fillColor('#6b7280').text(invoice.number, { align: 'right' });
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
    .text(invoice.status.replace('_', ' '), { align: 'right' });
  doc.moveDown(2);

  // From / To
  const startY = doc.y;
  doc.fontSize(10).fillColor('#6b7280').text('FROM');
  doc.fontSize(12).fillColor('#111827').text(freelancer.name);
  doc.fontSize(10).fillColor('#374151').text(freelancer.email || '');
  doc.moveDown();

  doc.fontSize(10).fillColor('#6b7280').text('BILL TO');
  doc.fontSize(12).fillColor('#111827').text(invoice.client.name);
  doc.fontSize(10).fillColor('#374151')
    .text(invoice.client.company || '')
    .text(invoice.client.email || '');
  doc.moveDown();

  // Dates
  doc.fontSize(10).fillColor('#374151')
    .text(`Issue date: ${new Date(invoice.issueDate).toLocaleDateString('en-IN')}`)
    .text(`Due date: ${new Date(invoice.dueDate).toLocaleDateString('en-IN')}`);
  doc.moveDown(2);

  // Items table header
  const tableTop = doc.y;
  doc.fontSize(10).fillColor('#6b7280');
  doc.text('DESCRIPTION', 50, tableTop);
  doc.text('QTY', 320, tableTop, { width: 50, align: 'right' });
  doc.text('UNIT PRICE', 380, tableTop, { width: 80, align: 'right' });
  doc.text('AMOUNT', 480, tableTop, { width: 65, align: 'right' });
  doc.moveTo(50, tableTop + 15).lineTo(545, tableTop + 15).strokeColor('#d1d5db').stroke();

  // Items rows
  let y = tableTop + 25;
  doc.fillColor('#111827');
  for (const item of invoice.items) {
    const unitPricePaise = toPaise(item.unitPrice);
    const amount = Math.round(item.quantity * unitPricePaise);
    doc.fontSize(10)
      .text(item.description, 50, y, { width: 260, ellipsis: true })
      .text(String(item.quantity), 320, y, { width: 50, align: 'right' })
      .text(fmt(unitPricePaise), 380, y, { width: 80, align: 'right' })
      .text(fmt(amount), 480, y, { width: 65, align: 'right' });
    y += 20;
  }
  doc.moveTo(50, y).lineTo(545, y).strokeColor('#d1d5db').stroke();
  y += 15;

  // Totals
  doc.fontSize(10);
  doc.text('Subtotal', 380, y, { width: 80, align: 'right' })
    .text(fmt(invoice.subtotal), 480, y, { width: 65, align: 'right' });
  y += 18;
  doc.text(`Tax (${invoice.taxRate}%)`, 380, y, { width: 80, align: 'right' })
    .text(fmt(invoice.taxAmount), 480, y, { width: 65, align: 'right' });
  y += 18;
  doc.fontSize(12).fillColor('#111827');
  doc.text('TOTAL', 380, y, { width: 80, align: 'right' })
    .text(fmt(invoice.total), 480, y, { width: 65, align: 'right' });
  y += 30;

  // Notes
  if (invoice.notes) {
    doc.fontSize(9).fillColor('#6b7280').text(`Notes: ${invoice.notes}`, 50, y);
    y += 30;
  }

  // Payment history
  const completedPayments = payments.filter(p => p.status === 'COMPLETED');
  if (completedPayments.length > 0) {
    y += 10;
    doc.fontSize(11).fillColor('#111827').text('Payment history', 50, y);
    y += 18;
    doc.fontSize(9).fillColor('#374151');
    for (const p of completedPayments) {
      doc.text(
        `${new Date(p.paidOn).toLocaleDateString('en-IN')}  ${fmt(p.amount)}  via ${p.method}${p.reference ? ` (ref: ${p.reference})` : ''}`,
        50, y
      );
      y += 14;
    }
  }

  doc.end();
  return doc;
};