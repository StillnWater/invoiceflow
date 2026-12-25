import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.MONGO_URI = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/invoiceflow_test';
process.env.JWT_SECRET = 'test_secret';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.NODE_ENV = 'test';

const { default: app } = await import('../src/app.js');
const { User } = await import('../src/models/user.model.js');
const { Client } = await import('../src/models/client.model.js');
const { Invoice } = await import('../src/models/invoice.model.js');
const { Payment } = await import('../src/models/payment.model.js');
const { default: jwt } = await import('jsonwebtoken');

describe('Invoice list authorization', () => {
  let clientToken, freelancerToken, adminToken, ownClient, otherClient, ownSent;
  const createUser = (name, email, role) => User.create({ name, email, role, passwordHash: 'synthetic-test-only' });
  const token = user => jwt.sign({ userId: user._id, role: user.role, tokenVersion: 0 }, process.env.JWT_SECRET);
  async function list(auth, filters = {}) {
    return (await request(app).get('/api/invoices').query(filters).set('Cookie', 'token=' + auth).expect(200)).body;
  }

  before(async () => {
    await mongoose.connect(process.env.MONGO_URI);
    await mongoose.connection.dropDatabase();
    const freelancer = await createUser('Freelancer A', 'a@example.test', 'FREELANCER');
    const other = await createUser('Freelancer B', 'b@example.test', 'FREELANCER');
    const user = await createUser('Client A', 'c@example.test', 'CLIENT');
    const admin = await createUser('Admin', 'admin@example.test', 'ADMIN');
    ownClient = await Client.create({ freelancer: freelancer._id, user: user._id, name: 'Own client', email: user.email });
    otherClient = await Client.create({ freelancer: other._id, name: 'Other client', email: 'other@example.test' });
    const invoice = (f, c, number, status) => ({ freelancer: f._id, client: c._id, number, status, dueDate: new Date('2027-01-15'), items: [{ description: 'Synthetic', quantity: 1, unitPrice: 10 }], subtotal: 1000, total: 1000 });
    [ownSent] = await Invoice.create([
      invoice(freelancer, ownClient, 'INV-A1', 'SENT'),
      invoice(freelancer, ownClient, 'INV-A2', 'DRAFT'),
      invoice(other, otherClient, 'INV-B1', 'SENT'),
      invoice(other, otherClient, 'INV-B2', 'DRAFT'),
    ]);
    clientToken = token(user);
    freelancerToken = token(freelancer);
    adminToken = token(admin);
  });

  after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.connection.close();
  });

  it('lists only visible invoices for a client, including matching filters', async () => {
    for (const filters of [{}, { status: 'SENT', client: ownClient.id }]) {
      const result = await list(clientToken, filters);
      assert.equal(result.total, 1);
      assert.deepEqual(result.invoices.map(i => i._id), [ownSent.id]);
    }
  });

  it('keeps the client visibility restriction when a status filter is supplied', async () => {
    const result = await list(clientToken, { status: 'DRAFT' });
    assert.equal(result.total, 0);
    assert.deepEqual(result.invoices, []);
  });

  it('keeps the client ownership restriction when a client filter is supplied', async () => {
    const result = await list(clientToken, { client: otherClient.id });
    assert.equal(result.total, 0);
    assert.deepEqual(result.invoices, []);
  });

  it('returns only a freelancer’s invoices, and preserves admin filtering', async () => {
    assert.equal((await list(freelancerToken)).total, 2);
    assert.equal((await list(freelancerToken, { client: otherClient.id })).total, 0);
    assert.equal((await list(adminToken, { status: 'DRAFT' })).total, 2);
  });

  it('rejects invalid scalar filters', async () => {
    await request(app).get('/api/invoices').query({ status: 'INVALID' }).set('Cookie', 'token=' + clientToken).expect(400);
    await request(app).get('/api/invoices').query({ client: 'invalid' }).set('Cookie', 'token=' + clientToken).expect(400);
  });

  it('includes only completed payments on each visible client page, even for tied dates', async () => {
    const createdAt = new Date('2026-01-01');
    const invoices = await Invoice.insertMany(Array.from({ length: 100 }, (_, i) => ({
      freelancer: ownSent.freelancer, client: ownClient._id, number: `PAGE-${i}`,
      status: 'PAID', dueDate: new Date('2027-01-15'), createdAt, subtotal: 10000, total: 10000,
    })));
    const payment = invoice => ({
      invoice: invoice._id, recordedBy: invoice.freelancer, amount: 10000, method: 'UPI',
    });
    const visible = [ownSent, ...invoices];
    const hidden = await Invoice.find({ number: { $in: ['INV-A2', 'INV-B1'] } });
    await Payment.insertMany([
      ...visible.map(payment), ...hidden.map(payment), { ...payment(ownSent), status: 'REVERSED' },
    ]);

    assert.equal((await list(clientToken)).payments, undefined);
    assert.equal((await list(freelancerToken, { includePayments: true })).payments, undefined);
    const first = await list(clientToken, { includePayments: true, page: 1, limit: 100 });
    const last = await list(clientToken, { includePayments: true, page: 2, limit: 100 });
    assert.equal(first.pages, 2);
    assert.equal(first.payments.length, 100);
    assert.equal(last.payments.length, 1);
    for (const page of [first, last]) {
      assert.deepEqual(page.payments.map(p => p.invoice).sort(), page.invoices.map(i => i._id).sort());
      assert.ok(page.payments.every(p => p.status === 'COMPLETED' && !('recordedBy' in p)));
    }
    const payments = [...first.payments, ...last.payments];
    assert.deepEqual(payments.map(p => p.invoice).sort(), visible.map(i => i.id).sort());
    assert.equal(payments.reduce((total, p) => total + p.amount, 0), 1010000);
  });
});
