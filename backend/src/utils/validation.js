export const validationError = (message) => Object.assign(new Error(message), { status: 400 });

export const parsePositiveInteger = (value, name, maximum) => {
  if (!['number', 'string'].includes(typeof value) ||
      (typeof value === 'string' && !/^\d+$/.test(value))) {
    throw validationError(name + ' must be an integer');
  }
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1 || n > maximum) {
    throw validationError(name + ' must be between 1 and ' + maximum);
  }
  return n;
};

export const parsePagination = (query, defaultLimit = 20) => ({
  page: parsePositiveInteger(query.page ?? 1, 'page', 100000),
  limit: parsePositiveInteger(query.limit ?? defaultLimit, 'limit', 100),
});

export const validateInvoiceValues = ({ items, taxRate, dueDate }) => {
  if (!Array.isArray(items) || items.length === 0 || items.length > 1000) {
    throw validationError('Invoice must have between 1 and 1000 items');
  }
  if (typeof taxRate !== 'number' || !Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
    throw validationError('Tax rate must be between 0 and 100');
  }
  if ((typeof dueDate !== 'string' && !(dueDate instanceof Date)) || !Number.isFinite(new Date(dueDate).getTime())) {
    throw validationError('Valid due date is required');
  }
  for (const item of items) {
    if (!item || typeof item.description !== 'string' || !item.description.trim() ||
        typeof item.quantity !== 'number' || !Number.isFinite(item.quantity) || item.quantity < 0.01 ||
        typeof item.unitPrice !== 'number' || !Number.isFinite(item.unitPrice) || item.unitPrice < 0 ||
        !Number.isSafeInteger(Math.round(item.unitPrice * 100)) ||
        !Number.isSafeInteger(Math.round(item.quantity * Math.round(item.unitPrice * 100)))) {
      throw validationError('Invalid invoice line item');
    }
  }
};

export const validateTotals = ({ subtotal, taxAmount, total }) => {
  if (![subtotal, taxAmount, total].every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw validationError('Invoice amounts exceed supported limits');
  }
};
