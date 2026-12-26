import { gstSettings, currencyCode } from '../utils/finance.js';
import { Business } from '../models/workspace.model.js';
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

export function invoiceOptions(data, existing = {}) {
  const currency = currencyCode(data.currency === undefined ? existing.currency : data.currency);
  const options = { currency, gst: gstSettings(data.gst === undefined ? existing.gst : data.gst, currency) };
  for (const key of ['terms', 'template', 'logo', 'signature', 'frequency']) {
    const value = data[key] === undefined ? existing[key] : data[key];
    if (value === undefined) continue;
    if (typeof value !== 'string') throw validationError('Invalid ' + key);
    if (['logo', 'signature'].includes(key) && value &&
        (value.length > 180000 || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(value))) {
      throw validationError('Invalid or oversized ' + key);
    }
    options[key] = value;
  }
  return options;
}

export const calculateTotals = (items, taxRate = 0, discountRate = 0) => {
  if (!Number.isFinite(discountRate) || discountRate < 0 || discountRate > 100) {
    throw validationError('Discount must be between 0 and 100');
  }
  let subtotal = 0;
  for (const item of items) {
    const unitPricePaise = toPaise(item.unitPrice);
    subtotal += Math.round(item.quantity * unitPricePaise);
  }
  const discountAmount = Math.round(subtotal * discountRate / 100);
  const taxable = subtotal - discountAmount;
  const taxAmount = Math.round(taxable * taxRate / 100);
  const total = taxable + taxAmount;
  const totals = { subtotal, discountAmount, taxAmount, total };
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

  const { discountRate = 0 } = data;
  const totals = calculateTotals(items, taxRate, discountRate);
  const number = await getNextInvoiceNumber(freelancerId);

  const business = await Business.findOne({ owner: freelancerId });
  const invoice = new Invoice({
    seller: business ? { name: business.name, address: business.address, phone: business.phone } : undefined,
    freelancer: freelancerId,
    client: clientId,
    number,
    items,
    ...invoiceOptions(data),
    ...totals,
    discountRate,
    taxRate,
    currency,
    dueDate,
    notes,
    status: 'DRAFT',
  });

  await invoice.save();
  return invoice;
};