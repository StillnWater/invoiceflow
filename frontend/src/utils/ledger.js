// The append-only ledger includes both original events and their opposite-sign reversals.
export function ledgerBalance(entries) {
  return entries.reduce((sum, entry) => sum + (entry.direction === 'DEBIT' ? entry.amount : -entry.amount), 0);
}
