import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import mongoose from 'mongoose';
import request from 'supertest';
import bcrypt from 'bcryptjs';

process.env.MONGO_URI = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/invoiceflow_test';
process.env.JWT_SECRET = 'test_secret';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.NODE_ENV = 'test';

const { default: app } = await import('../src/app.js');
const { User } = await import('../src/models/user.model.js');
const { Client } = await import('../src/models/client.model.js');
const { Invoice } = await import('../src/models/invoice.model.js');
const { Payment } = await import('../src/models/payment.model.js');
const { LedgerEntry } = await import('../src/models/ledger.model.js');
const { Counter } = await import('../src/models/counter.model.js');
const { default: jwt } = await import('jsonwebtoken');

describe('Ledger & Payments (Phase 4)', () => {
  let freelancerToken;
  let clientToken;
  let freelancerId;
  let clientId;
  let invoiceId;

  before(async () => {
    await mongoose.connect(process.env.MONGO_URI);
    await mongoose.connection.dropDatabase();

    const passwordHash = await bcrypt.hash('password123', 10);

    const freelancer = new User({
      name: 'Test Freelancer',
      email: 'freelancer@test.com',
      passwordHash,
      role: 'FREELANCER',
    });
    await freelancer.save();
    freelancerId = freelancer._id;

    freelancerToken = jwt.sign(
      { userId: freelancerId, role: 'FREELANCER', tokenVersion: 0 },
      process.env.JWT_SECRET
    );

    const clientUser = new User({
      name: 'Test Client User',
      email: 'client-user@test.com',
      passwordHash,
      role: 'CLIENT',
    });
    await clientUser.save();
    clientToken = jwt.sign(
      { userId: clientUser._id, role: 'CLIENT', tokenVersion: 0 },
      process.env.JWT_SECRET
    );

    const client = new Client({
      freelancer: freelancerId,
      user: clientUser._id,
      name: 'Test Client',
      email: 'client@test.com',
    });
    await client.save();
    clientId = client._id;
  });

  after(async () => {
    // Ledger entries are immutable so we cannot deleteMany; drop the DB instead
    await mongoose.connection.dropDatabase();
    await mongoose.connection.close();
  });

  describe('POST /api/invoices/:id/send', () => {
    it('should send invoice and create CHARGE entry', async () => {
      // Create a draft invoice with amount in paise
      // 1.5 * 100 = 150 paise
      const createRes = await request(app)
        .post('/api/invoices')
        .set('Cookie', `token=${freelancerToken}`)
        .send({
          clientId,
          items: [{ description: 'Service', quantity: 1, unitPrice: 1.5 }],
          dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        })
        .expect(201);

      invoiceId = createRes.body.invoice._id;

      // Send the invoice
      const res = await request(app)
        .post(`/api/invoices/${invoiceId}/send`)
        .set('Cookie', `token=${freelancerToken}`)
        .expect(200);

      assert.strictEqual(res.body.invoice.status, 'SENT');
      assert.ok(res.body.invoice.sentAt); // sentAt should be set
      assert.strictEqual(res.body.balance, 150); // 1.5 * 100 paise
    });

    it('should reject sending twice', async () => {
      await request(app)
        .post(`/api/invoices/${invoiceId}/send`)
        .set('Cookie', `token=${freelancerToken}`)
        .expect(409);

      const entries = await LedgerEntry.find({ invoice: invoiceId });
      assert.strictEqual(entries.length, 1); // Still only 1 CHARGE
    });
  });

  describe('POST /api/invoices/:id/payments', () => {
    it('should record partial payment', async () => {
      const res = await request(app)
        .post(`/api/invoices/${invoiceId}/payments`)
        .set('Cookie', `token=${freelancerToken}`)
        .send({
          amount: 75, // 75 paise (half of 150)
          method: 'UPI',
          reference: 'txn_123',
          idempotencyKey: 'pay-partial-1',
        })
        .expect(200);

      assert.strictEqual(res.body.payment.amount, 75);
      assert.strictEqual(res.body.remainingBalance, 75);
      assert.strictEqual(res.body.invoiceStatus, 'PARTIALLY_PAID');

      // Check ledger
      const ledgerEntries = await LedgerEntry.find({ invoice: invoiceId }).sort({ createdAt: 1 });
      assert.strictEqual(ledgerEntries.length, 2);
      assert.strictEqual(ledgerEntries[1].type, 'PAYMENT');
      assert.strictEqual(ledgerEntries[1].direction, 'CREDIT');
    });

    it('should reject overpayment while partially paid', async () => {
      const res = await request(app)
        .post(`/api/invoices/${invoiceId}/payments`)
        .set('Cookie', `token=${freelancerToken}`)
        .send({
          amount: 76, // More than remaining 75
          method: 'CASH',
          idempotencyKey: 'pay-over-1',
        })
        .expect(400);

      assert.ok(res.body.message.includes('exceeds remaining balance'));
    });

    it('should accept full payment', async () => {
      const res = await request(app)
        .post(`/api/invoices/${invoiceId}/payments`)
        .set('Cookie', `token=${freelancerToken}`)
        .send({
          amount: 75,
          method: 'UPI',
          reference: 'txn_456',
          idempotencyKey: 'pay-full-1',
        })
        .expect(200);

      assert.strictEqual(res.body.remainingBalance, 0);
      assert.strictEqual(res.body.invoiceStatus, 'PAID');
    });

    it('should reject payment on fully paid invoice', async () => {
      const res = await request(app)
        .post(`/api/invoices/${invoiceId}/payments`)
        .set('Cookie', `token=${freelancerToken}`)
        .send({
          amount: 10,
          method: 'CASH',
          idempotencyKey: 'pay-after-paid',
        })
        .expect(400);
    });

    it('should handle idempotency key', async () => {
      // Try with same idempotency key as the partial payment
      const res = await request(app)
        .post(`/api/invoices/${invoiceId}/payments`)
        .set('Cookie', `token=${freelancerToken}`)
        .send({
          amount: 1000,
          method: 'CASH',
          idempotencyKey: 'pay-partial-1', // Already used
        })
        .expect(200);

      assert.strictEqual(res.body.message, 'Payment already recorded');
    });
  });

  describe('GET /api/invoices/:id/payments', () => {
    it('should allow the linked client to view their invoice payment history', async () => {
      const res = await request(app)
        .get(`/api/invoices/${invoiceId}/payments`)
        .set('Cookie', `token=${clientToken}`)
        .expect(200);

      assert.strictEqual(res.body.payments.length, 2);
      assert.ok(res.body.payments.every(payment => payment.status === 'COMPLETED'));
    });
  });

  describe('Ledger immutability', () => {
    it('should reject updating a ledger entry', async () => {
      const entry = await LedgerEntry.findOne({ invoice: invoiceId });

      try {
        await LedgerEntry.updateOne({ _id: entry._id }, { memo: 'hacked' });
        assert.fail('Should have thrown');
      } catch (e) {
        assert.ok(e.message.includes('immutable'));
      }
    });

    it('should reject deleting a ledger entry', async () => {
      const entry = await LedgerEntry.findOne({ invoice: invoiceId });

      try {
        await LedgerEntry.deleteOne({ _id: entry._id });
        assert.fail('Should have thrown');
      } catch (e) {
        assert.ok(e.message.includes('immutable'));
      }
    });
  });

  describe('Parallel payments (concurrency)', () => {
    it('should never exceed total with 5 parallel payments', async () => {
      // Create a new invoice with total 300 paise
      const invRes = await request(app)
        .post('/api/invoices')
        .set('Cookie', `token=${freelancerToken}`)
        .send({
          clientId,
          items: [{ description: 'Item', quantity: 1, unitPrice: 3 }],
          dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        })
        .expect(201);

      const parInvoiceId = invRes.body.invoice._id;

      // Send it
      await request(app)
        .post(`/api/invoices/${parInvoiceId}/send`)
        .set('Cookie', `token=${freelancerToken}`)
        .expect(200);

      // Fire 5 parallel payments of 100 each (total would be 500 > 300 if unprotected)
      const paymentPromises = [1, 2, 3, 4, 5].map(i =>
        request(app)
          .post(`/api/invoices/${parInvoiceId}/payments`)
          .set('Cookie', `token=${freelancerToken}`)
          .send({
            amount: 100,
            method: 'UPI',
            idempotencyKey: `parallel-pay-${i}`,
          })
      );

      const results = await Promise.all(paymentPromises);

      // Count successful payments
      const successful = results.filter(r => r.status === 200).length;
      const rejected = results.filter(r => r.status === 400).length;

      // Total charged is 300, each payment is 100, so at most 3 can succeed
      assert.ok(successful <= 3, `Expected at most 3 successful payments, got ${successful}`);
      assert.strictEqual(rejected, 5 - successful);

      // Verify ledger: total PAYMENT credits must not exceed CHARGE
      const chargeEntries = await LedgerEntry.find({
        invoice: parInvoiceId,
        type: 'CHARGE',
        $or: [{ reverses: null }, { reverses: { $exists: false } }],
      });
      const chargeTotal = chargeEntries.reduce((sum, e) => sum + e.amount, 0);

      const paymentEntries = await LedgerEntry.find({
        invoice: parInvoiceId,
        type: 'PAYMENT',
        direction: 'CREDIT',
        $or: [{ reverses: null }, { reverses: { $exists: false } }],
      });
      const paymentTotal = paymentEntries.reduce((sum, e) => sum + e.amount, 0);

      assert.ok(paymentTotal <= chargeTotal, `Payment total ${paymentTotal} exceeds charge total ${chargeTotal}`);

      // Invoice should be PAID if exactly 3 succeeded
      const invoice = await Invoice.findById(parInvoiceId);
      if (successful === 3) {
        assert.strictEqual(invoice.status, 'PAID');
      }
    });
  });

  describe('POST /api/invoices/:id/void', () => {
    it('should reject voiding invoice with payments (simplified policy)', async () => {
      // Create a new invoice with payments for this test
      const invRes = await request(app)
        .post('/api/invoices')
        .set('Cookie', `token=${freelancerToken}`)
        .send({
          clientId,
          items: [{ description: 'Item', quantity: 1, unitPrice: 2 }],
          dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        })
        .expect(201);

      const newInvoiceId = invRes.body.invoice._id;

      // Send it
      await request(app)
        .post(`/api/invoices/${newInvoiceId}/send`)
        .set('Cookie', `token=${freelancerToken}`)
        .expect(200);

      // Record a payment
      await request(app)
        .post(`/api/invoices/${newInvoiceId}/payments`)
        .set('Cookie', `token=${freelancerToken}`)
        .send({
          amount: 200,
          method: 'UPI',
          idempotencyKey: 'pay-full-2',
        })
        .expect(200);

      // Try to void
      const res = await request(app)
        .post(`/api/invoices/${newInvoiceId}/void`)
        .set('Cookie', `token=${freelancerToken}`)
        .expect(400);

      assert.ok(res.body.message.includes('Cannot void'));
    });
  });
});