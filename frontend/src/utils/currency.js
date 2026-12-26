export const currencies = ['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'SGD', 'AED'];

export function selectedCurrency() {
  try {
    const value = sessionStorage.getItem('invoiceflow-currency');
    if (currencies.includes(value)) return value;
  } catch { /* Storage may be disabled. */ }
  return 'INR';
}
