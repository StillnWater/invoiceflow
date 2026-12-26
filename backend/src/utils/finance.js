import { validationError } from './validation.js';

export const currencies = ['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'SGD', 'AED'];

export function currencyCode(code = 'INR') {
  if (!currencies.includes(code)) throw validationError('Unsupported currency');
  return code;
}

export function gstSettings(value, currency) {
  if (value == null) return null;
  if (currency !== 'INR' || !['local', 'interstate'].includes(value.mode)) throw validationError('Select an INR GST mode');
  const fields = ['supplierId', 'buyerId', 'supplierAddress', 'buyerAddress', 'place', 'code'];
  const result = { mode: value.mode };
  for (const field of fields) {
    const v = value[field] ?? '';
    if (typeof v !== 'string' || v.length > 200 || (field !== 'buyerId' && !v.trim())) {
      throw validationError('Complete the GST details');
    }
    result[field] = v.trim();
  }
  for (const id of [result.supplierId, result.buyerId]) {
    if (id && !/^\d{2}[A-Z0-9]{13}$/.test(id)) throw validationError('GSTIN must start with two digits and contain 15 characters');
  }
  if (!/^(\d{4}|\d{6}|\d{8})$/.test(result.code)) throw validationError('Use a 4, 6 or 8 digit HSN/SAC');
  return result;
}
