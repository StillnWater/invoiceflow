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

describe('Client Statement', () => {
  let freelancerToken;
  let freelancerId;
  let clientId;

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

    const client = new Client({
      freelancer: freelancerId,
      name: 'Statement Client',
      email: 'stmt@test.com',
    });
    await client.save();
    clientId = client._id;
  });

  after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.connection.close();
  });

  it('should return statement with running balance matching invoice flows', async () => {
    // Invoice 1: 200 paise, sent, fully paid
    const inv1 = await request(app)
      .post('/api/invoices')
      .set('Cookie', `token=${freelancerToken}`)
      .send({
        clientId,
        items: [{ description: 'A', quantity: 1, unitPrice: 2 }],
        dueDate: new Date(Date.now() + 30 * 86400000).toISOString(),
      })
      .expect(201);
    await request(app).post(`/api/invoices/${inv1.body.invoice._id}/send`).set('Cookie', `token=${freelancerToken}`).expect(200);
    await request(app)
      .post(`/api/invoices/${inv1.body.invoice._id}/payments`)
      .set('Cookie', `token=${freelancerToken}`)
      .send({ amount: 200, method: 'UPI', idempotencyKey: 'stmt-pay-1' })
      .expect(200);

    // Invoice 2: 150 paise, sent, partial 50 paid => outstanding 100
    const inv2 = await request(app)
      .post('/api/invoices')
      .set('Cookie', `token=${freelancerToken}`)
      .send({
        clientId,
        items: [{ description: 'B', quantity: 1, unitPrice: 1.5 }],
        dueDate: new Date(Date.now() + 30 * 86400000).toISOString(),
      })
      .expect(201);
    await request(app).post(`/api/invoices/${inv2.body.invoice._id}/send`).set('Cookie', `token=${freelancerToken}`).expect(200);
    await request(app)
      .post(`/api/invoices/${inv2.body.invoice._id}/payments`)
      .set('Cookie', `token=${freelancerToken}`)
      .send({ amount: 50, method: 'CASH', idempotencyKey: 'stmt-pay-2' })
      .expect(200);

    // Get statement
    const res = await request(app)
      .get(`/api/clients/${clientId}/statement`)
      .set('Cookie', `token=${freelancerToken}`)
      .expect(200);

    assert.strictEqual(res.body.total, 4); // CHARGE, PAYMENT, CHARGE, PAYMENT

    // Final running balance = 200 - 200 + 150 - 50 = 100
    const lastEntry = res.body.entries[0]; // sorted desc by createdAt
    assert.strictEqual(lastEntry.runningBalance, 100);

    // Statement balance should match outstanding of invoice 2
    const inv2Detail = await request(app)
      .get(`/api/invoices/${inv2.body.invoice._id}`)
      .set('Cookie', `token=${freelancerToken}`)
      .expect(200);
    assert.strictEqual(inv2Detail.body.invoice.status, 'PARTIALLY_PAID');
  });

  it('should return 404 for another freelancer client', async () => {
    const other = new User({
      name: 'Other',
      email: 'other@test.com',
      passwordHash: await bcrypt.hash('password123', 10),
      role: 'FREELANCER',
    });
    await other.save();
    const otherClient = new Client({ freelancer: other._id, name: 'OC', email: 'oc@test.com' });
    await otherClient.save();

    await request(app)
      .get(`/api/clients/${otherClient._id}/statement`)
      .set('Cookie', `token=${freelancerToken}`)
      .expect(404);
  });

  it('includes the entire selected end date and validates date ranges', async () => {
    const { LedgerEntry } = await import('../src/models/ledger.model.js');
    const boundaryClient = new Client({
      freelancer: freelancerId,
      name: 'Boundary Client',
      email: 'boundary@test.com',
    });
    await boundaryClient.save();
    const entries = [
      ['2026-12-25T00:00:00.000Z', 'start of end day'],
      ['2026-12-25T12:00:00.000Z', 'middle of end day'],
      ['2026-12-25T23:59:59.999Z', 'end of end day'],
      ['2026-12-26T00:00:00.000Z', 'start of next day'],
    ];
    for (const [createdAt, memo] of entries) {
      await LedgerEntry.create({
        freelancer: freelancerId,
        client: boundaryClient._id,
        type: 'CHARGE',
        amount: 1,
        direction: 'DEBIT',
        memo,
        createdAt: new Date(createdAt),
      });
    }

    const res = await request(app)
      .get(`/api/clients/${boundaryClient._id}/statement?startDate=2026-12-25&endDate=2026-12-25&limit=100`)
      .set('Cookie', `token=${freelancerToken}`)
      .expect(200);
    assert.deepStrictEqual(
      res.body.entries.map((entry) => entry.memo).sort(),
      ['end of end day', 'middle of end day', 'start of end day']
    );

    await request(app)
      .get(`/api/clients/${clientId}/statement?endDate=not-a-date`)
      .set('Cookie', `token=${freelancerToken}`)
      .expect(400);
    await request(app)
      .get(`/api/clients/${clientId}/statement?startDate=2026-12-26&endDate=2026-12-25`)
      .set('Cookie', `token=${freelancerToken}`)
      .expect(400);
    await request(app)
      .get(`/api/clients/${clientId}/statement?endDate=2026-12-25&endDate=2026-12-26`)
      .set('Cookie', `token=${freelancerToken}`)
      .expect(400);
    await request(app)
      .get(`/api/clients/${clientId}/statement?endDate=2026-12-25T12:00:00`)
      .set('Cookie', `token=${freelancerToken}`)
      .expect(400);
    await request(app)
      .get(`/api/clients/${clientId}/statement?endDate=2026-13-01`)
      .set('Cookie', `token=${freelancerToken}`)
      .expect(400);
    await request(app)
      .get(`/api/clients/${clientId}/statement?startDate=2026-01-32`)
      .set('Cookie', `token=${freelancerToken}`)
      .expect(400);
  });

  it('paginates a period deterministically with a stable closing balance', async () => {
    const { LedgerEntry } = await import('../src/models/ledger.model.js');
    const pagedClient = await Client.create({
      freelancer: freelancerId,
      name: 'Paged Client',
      email: 'paged@test.com',
    });
    const otherClient = await Client.create({
      freelancer: freelancerId,
      name: 'Other Scoped Client',
      email: 'other-scoped@test.com',
    });
    const statementTime = new Date('2026-02-01T12:00:00.000Z');
    const expectedBalanceById = new Map();
    const periodEntries = [];
    let expectedClosingBalance = 0;

    for (let index = 1; index <= 25; index += 1) {
      const direction = index % 2 ? 'DEBIT' : 'CREDIT';
      const entry = await LedgerEntry.create({
        freelancer: freelancerId,
        client: pagedClient._id,
        type: direction === 'DEBIT' ? 'CHARGE' : 'PAYMENT',
        amount: index,
        direction,
        memo: `page-entry-${index}`,
        createdAt: statementTime,
      });
      expectedClosingBalance += direction === 'DEBIT' ? index : -index;
      expectedBalanceById.set(String(entry._id), expectedClosingBalance);
      periodEntries.push(entry);
    }

    await LedgerEntry.create({
      freelancer: freelancerId,
      client: pagedClient._id,
      type: 'CHARGE',
      amount: 1000,
      direction: 'DEBIT',
      memo: 'outside-period',
      createdAt: new Date('2026-02-02T00:00:00.000Z'),
    });
    await LedgerEntry.create({
      freelancer: freelancerId,
      client: otherClient._id,
      type: 'CHARGE',
      amount: 2000,
      direction: 'DEBIT',
      memo: 'other-client',
      createdAt: statementTime,
    });

    const query = 'startDate=2026-02-01&endDate=2026-02-01&limit=20';
    const firstPage = await request(app)
      .get(`/api/clients/${pagedClient._id}/statement?${query}&page=1`)
      .set('Cookie', `token=${freelancerToken}`)
      .expect(200);
    const secondPage = await request(app)
      .get(`/api/clients/${pagedClient._id}/statement?${query}&page=2`)
      .set('Cookie', `token=${freelancerToken}`)
      .expect(200);
    const emptyPage = await request(app)
      .get(`/api/clients/${pagedClient._id}/statement?${query}&page=3`)
      .set('Cookie', `token=${freelancerToken}`)
      .expect(200);

    for (const page of [firstPage, secondPage, emptyPage]) {
      assert.strictEqual(page.body.total, 25);
      assert.strictEqual(page.body.pages, 2);
      assert.strictEqual(page.body.closingBalance, expectedClosingBalance);
    }
    assert.strictEqual(firstPage.body.entries.length, 20);
    assert.strictEqual(secondPage.body.entries.length, 5);
    assert.deepStrictEqual(emptyPage.body.entries, []);
    const allEntries = [...firstPage.body.entries, ...secondPage.body.entries];
    assert.deepStrictEqual(
      allEntries.map((entry) => entry._id),
      periodEntries.slice().reverse().map((entry) => String(entry._id))
    );
    for (const entry of allEntries) {
      assert.strictEqual(entry.runningBalance, expectedBalanceById.get(entry._id));
    }

    const emptyPeriod = await request(app)
      .get(`/api/clients/${pagedClient._id}/statement?startDate=2026-02-03&endDate=2026-02-03&limit=20`)
      .set('Cookie', `token=${freelancerToken}`)
      .expect(200);
    assert.deepStrictEqual(emptyPeriod.body.entries, []);
    assert.strictEqual(emptyPeriod.body.total, 0);
    assert.strictEqual(emptyPeriod.body.pages, 0);
    assert.strictEqual(emptyPeriod.body.closingBalance, 0);
  });
});
