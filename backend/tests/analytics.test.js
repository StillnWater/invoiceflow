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
const { default: jwt } = await import('jsonwebtoken');

describe('Analytics', () => {
  let freelancerToken;
  let freelancerId;
  let clientId;

  before(async () => {
    await mongoose.connect(process.env.MONGO_URI);
    await mongoose.connection.dropDatabase();

    const passwordHash = await bcrypt.hash('password123', 10);
    const freelancer = new User({
      name: 'Analytics Freelancer',
      email: 'analytics@test.com',
      passwordHash,
      role: 'FREELANCER',
    });
    await freelancer.save();
    freelancerId = freelancer._id;

    freelancerToken = jwt.sign(
      { userId: freelancerId, role: 'FREELANCER', tokenVersion: 0 },
      process.env.JWT_SECRET
    );

    const client = new Client({
      freelancer: freelancerId,
      name: 'Analytics Client',
      email: 'analytics-client@test.com',
    });
    await client.save();
    clientId = client._id;
  });

  after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.connection.close();
  });

  it('should return zeroed KPIs for a brand-new freelancer', async () => {
    const res = await request(app)
      .get('/api/analytics/summary')
      .set('Cookie', `token=${freelancerToken}`)
      .expect(200);

    assert.strictEqual(res.body.kpis.totalInvoiced, 0);
    assert.strictEqual(res.body.kpis.totalCollected, 0);
    assert.strictEqual(res.body.kpis.invoiceCount, 0);
    assert.ok(Array.isArray(res.body.monthlyRevenue));
    assert.strictEqual(res.body.monthlyRevenue.length, 6);
    assert.ok(Array.isArray(res.body.statusBreakdown));
    assert.ok(Array.isArray(res.body.topClients));
    assert.ok(Array.isArray(res.body.overdueInvoices));
  });

  it('should match manual sums after invoice and payment activity', async () => {
    // Invoice A: 10000 paise, sent, 4000 paid
    const invA = await request(app)
      .post('/api/invoices')
      .set('Cookie', `token=${freelancerToken}`)
      .send({
        clientId,
        items: [{ description: 'A', quantity: 1, unitPrice: 100 }],
        dueDate: new Date(Date.now() + 30 * 86400000).toISOString(),
      })
      .expect(201);
    await request(app).post(`/api/invoices/${invA.body.invoice._id}/send`).set('Cookie', `token=${freelancerToken}`).expect(200);
    await request(app)
      .post(`/api/invoices/${invA.body.invoice._id}/payments`)
      .set('Cookie', `token=${freelancerToken}`)
      .send({ amount: 4000, method: 'UPI', idempotencyKey: 'an-pay-1' })
      .expect(200);

    // Invoice B: 20000 paise, sent, unpaid, overdue (dueDate in the past)
    const invB = await request(app)
      .post('/api/invoices')
      .set('Cookie', `token=${freelancerToken}`)
      .send({
        clientId,
        items: [{ description: 'B', quantity: 1, unitPrice: 200 }],
        dueDate: new Date(Date.now() - 5 * 86400000).toISOString(),
      })
      .expect(201);
    await request(app).post(`/api/invoices/${invB.body.invoice._id}/send`).set('Cookie', `token=${freelancerToken}`).expect(200);

    // Invoice C: draft - should NOT count in totals
    await request(app)
      .post('/api/invoices')
      .set('Cookie', `token=${freelancerToken}`)
      .send({
        clientId,
        items: [{ description: 'C', quantity: 1, unitPrice: 999 }],
        dueDate: new Date(Date.now() + 30 * 86400000).toISOString(),
      })
      .expect(201);

    const res = await request(app)
      .get('/api/analytics/summary')
      .set('Cookie', `token=${freelancerToken}`)
      .expect(200);

    // totalInvoiced = 10000 + 20000 = 30000 (draft excluded)
    assert.strictEqual(res.body.kpis.totalInvoiced, 30000);
    // totalCollected = 4000
    assert.strictEqual(res.body.kpis.totalCollected, 4000);
    // outstanding = 26000
    assert.strictEqual(res.body.kpis.outstanding, 26000);
    // overdue: invoice B (20000, dueDate past)
    assert.strictEqual(res.body.kpis.overdueCount, 1);
    assert.strictEqual(res.body.kpis.overdueAmount, 20000);
    // invoiceCount excludes drafts
    assert.strictEqual(res.body.kpis.invoiceCount, 2);

    // monthlyRevenue: current month should show invoiced 30000, collected 4000
    const currentMonth = res.body.monthlyRevenue[res.body.monthlyRevenue.length - 1];
    const now = new Date();
    const expectedKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    assert.strictEqual(currentMonth.month, expectedKey);
    assert.strictEqual(currentMonth.invoiced, 30000);
    assert.strictEqual(currentMonth.collected, 4000);

    // statusBreakdown
    const sentEntry = res.body.statusBreakdown.find(s => s.status === 'SENT');
    const partialEntry = res.body.statusBreakdown.find(s => s.status === 'PARTIALLY_PAID');
    assert.ok(sentEntry);
    assert.ok(partialEntry);
    assert.strictEqual(sentEntry.count + partialEntry.count, 2);

    // topClients
    assert.strictEqual(res.body.topClients.length, 1);
    assert.strictEqual(res.body.topClients[0].invoiced, 30000);

    assert.equal(res.body.recentInvoices.length, 3);
    assert.equal(res.body.recentPayments[0].invoice._id, invA.body.invoice._id);
    assert.equal(res.body.recentPayments[0].amount, 4000);
    assert.equal(res.body.upcomingInvoices.length, 1);
    assert.equal(res.body.upcomingInvoices[0].balance, 6000);
    for (const [view, expected] of Object.entries({ invoiced: 2, collected: 1, outstanding: 2, overdue: 1 })) {
      const list = await request(app).get('/api/invoices').query({ view })
        .set('Cookie', `token=${freelancerToken}`).expect(200);
      assert.equal(list.body.total, expected);
      if (view === 'overdue') assert.equal(list.body.invoices[0]._id, invB.body.invoice._id);
    }

    // overdueInvoices detail
    assert.strictEqual(res.body.overdueInvoices.length, 1);
    assert.strictEqual(res.body.overdueInvoices[0].balance, 20000);
    assert.ok(res.body.overdueInvoices[0].daysOverdue >= 5);
  });

  it('should reject non-freelancer roles', async () => {
    const clientUser = new User({
      name: 'Analytics Client User',
      email: 'analytics-client-user@test.com',
      passwordHash: await bcrypt.hash('password123', 10),
      role: 'CLIENT',
    });
    await clientUser.save();
    const clientToken = jwt.sign(
      { userId: clientUser._id, role: 'CLIENT', tokenVersion: 0 },
      process.env.JWT_SECRET
    );

    await request(app)
      .get('/api/analytics/summary')
      .set('Cookie', `token=${clientToken}`)
      .expect(403);
  });
});