import { Invoice } from '../models/invoice.model.js';
import { Client } from '../models/client.model.js';
import { Counter } from '../models/counter.model.js';
import { toPaise } from '../utils/money.js';
import { validateInvoiceValues, validateTotals, validationError } from '../utils/validation.js';

export const getNextInvoiceNumber = async (freelancerId) => {
  const counter = await Counter.findOneAndUpdate(
    { freelancer: freelancerId },
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  const paddedSeq = String(counter.seq).padStart(4, '0');
  return `INV-${paddedSeq}`;
};

export const calculateTotals = (items, taxRate = 0) => {
  let subtotal = 0;
  for (const item of items) {
    const unitPricePaise = toPaise(item.unitPrice);
    subtotal += Math.round(item.quantity * unitPricePaise);
  }
  const taxAmount = Math.round((subtotal * taxRate) / 100);
  const total = subtotal + taxAmount;
  const totals = { subtotal, taxAmount, total };
  validateTotals(totals);
  return totals;
};

export const createDraftInvoice = async (freelancerId, data) => {
  const { clientId, items, taxRate = 0, dueDate, notes, currency = 'INR' } = data;

  validateInvoiceValues({ items, taxRate, dueDate });
  if (typeof clientId !== 'string' || !/^[a-f\d]{24}$/i.test(clientId)) throw validationError('Invalid client ID');
  // Verify client belongs to freelancer
  const client = await Client.findOne({ _id: clientId, freelancer: freelancerId });
  if (!client) {
    throw new Error('Client not found');
  }

  if (!items || items.length === 0) {
    throw new Error('Invoice must have at least one item');
  }

  const { subtotal, taxAmount, total } = calculateTotals(items, taxRate);
  const number = await getNextInvoiceNumber(freelancerId);

  const invoice = new Invoice({
    freelancer: freelancerId,
    client: clientId,
    number,
    items,
    subtotal,
    taxRate,
    taxAmount,
    total,
    currency,
    dueDate,
    notes,
    status: 'DRAFT',
  });

  await invoice.save();
  return invoice;
};