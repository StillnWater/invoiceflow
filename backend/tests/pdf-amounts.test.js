import assert from 'node:assert/strict';
import { it } from 'node:test';
import PDFDocument from 'pdfkit';
import { calculateTotals } from '../src/services/invoice.service.js';
import { generateInvoicePdf } from '../src/services/pdf.service.js';

it('renders PDF unit prices and rounded line amounts in the same currency as the totals', async (t) => {
  const items = [
    { description: 'Design work', quantity: 2, unitPrice: 500 },
    { description: 'Editing', quantity: 1.5, unitPrice: 10.01 },
  ];
  const invoice = {
    number: 'INV-0001', status: 'DRAFT', client: { name: 'Client' },
    issueDate: '2026-01-01', dueDate: '2026-01-31', currency: 'INR',
    items, taxRate: 18, ...calculateTotals(items, 18),
  };
  const text = t.mock.method(PDFDocument.prototype, 'text');
  const doc = await generateInvoicePdf(invoice, [], { name: 'Freelancer' });
  doc.resume();

  const amounts = text.mock.calls.map(call => call.arguments[0]).filter(value => value.startsWith('INR '));
  assert.deepEqual(amounts, [
    'INR 500.00', 'INR 1,000.00',
    'INR 10.01', 'INR 15.02',
    'INR 1,015.02', 'INR 182.70', 'INR 1,197.72',
  ]);
});
