import { expect, it } from 'vitest';
import { ledgerBalance } from './ledger';

it('shows zero due after a charge is reversed', () => {
  expect(ledgerBalance([{ direction:'DEBIT', amount:1000 }, { direction:'CREDIT', amount:1000 }])).toBe(0);
});

it('restores the amount due when a completed payment is reversed', () => {
  expect(ledgerBalance([{ direction:'DEBIT', amount:1000 }, { direction:'CREDIT', amount:100 }, { direction:'DEBIT', amount:100 }])).toBe(1000);
});
