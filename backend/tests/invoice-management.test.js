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

describe('Invoice management', () => {
  let freelancerToken;
  let freelancerId;
  let clientId;

  before(async () => {
    await mongoose.connect(process.env.MONGO_URI);
    await mongoose.connection.dropDatabase();

    const passwordHash = await bcrypt.hash('password123', 10);
    const freelancer = new User({
      name: 'Management Freelancer',
      email: 'management@test.com',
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
      name: 'Management Client',
      email: 'management-client@test.com',
    });
    await client.save();
    clientId = client._id;
  });

  after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.connection.close();
  });

  const call = (method, path = '') => request(app)[method]('/api/invoices' + path)
    .set('Cookie', 'token=' + freelancerToken);
  const draft = () => ({
    clientId, items: [{ description: 'Consulting', quantity: 2, unitPrice: 125 }],
    discountRate: 10, taxRate: 18, terms: 'Net 14', template: 'Forest', frequency: 'monthly',
    dueDate: new Date(Date.now() + 14 * 86400000).toISOString(),
  });

  it('applies discounts before tax on create and edit, and validates inputs', async () => {
    const { body: { invoice } } = await call('post').send(draft()).expect(201);
    assert.equal(invoice.discountAmount, 2500);
    assert.equal(invoice.taxAmount, 4050);
    assert.equal(invoice.total, 26550);
    const path = '/' + invoice._id;
    await call('put', path).send({ discountRate: 101 }).expect(400);
    await call('put', path).send({ logo: 'file:///invalid' }).expect(400);
    const edited = await call('put', path).send({ discountRate: 20 }).expect(200);
    assert.equal(edited.body.invoice.total, 23600);
    assert.equal(edited.body.invoice.template, 'Forest');
    assert.equal(edited.body.invoice.terms, 'Net 14');
  });

  it('combines literal search, amount, issue date, sort and pagination', async () => {
    const { body: { invoice } } = await call('post').send(draft()).expect(201);
    const day = invoice.issueDate.slice(0, 10);
    const list = await call('get').query({ q: 'management client', min: '236', max: '265.50',
      from: day, to: day, sort: 'total', order: 'desc', limit: 1 }).expect(200);
    assert.equal(list.body.total, 2);
    assert.equal(list.body.invoices[0]._id, invoice._id);
    assert.equal((await call('get').query({ q: invoice.number })).body.total, 1);
    assert.equal((await call('get').query({ q: '.*' })).body.total, 0);
    await call('get').query({ sort: 'unlisted' }).expect(400);
    await call('get').query({ from: '2025-02-30' }).expect(400);
    await call('get').query({ min: '-1' }).expect(400);
  });

  it('creates one draft per cycle without charging, then stops', async () => {
    const { runSchedules, nextDate } = await import('../src/services/recurrence.js');
    const { Invoice } = await import('../src/models/invoice.model.js');
    const { LedgerEntry } = await import('../src/models/ledger.model.js');
    const jan = new Date('2028-01-31T12:00:00Z');
    const feb = nextDate(jan, 'monthly');
    assert.equal(feb.getUTCDate(), 29);
    assert.equal(nextDate(feb, 'monthly', jan).getUTCDate(), 31);
    const { body: { invoice } } = await call('post').send(draft()).expect(201);
    const path = '/' + invoice._id;
    const sent = await call('post', path + '/send').expect(200);
    const when = new Date(sent.body.invoice.nextRun);
    await Promise.all([runSchedules(when), runSchedules(when)]);
    const children = await Invoice.find({ occurrence: { $exists: true } });
    assert.equal(children.length, 1);
    assert.equal(children[0].status, 'DRAFT');
    assert.equal(children[0].frequency, 'none');
    assert.equal(children[0].total, 26550);
    assert.equal(await LedgerEntry.countDocuments(), 1);
    await call('post', path + '/stop').expect(200);
    await runSchedules(nextDate(when, 'yearly'));
    assert.equal(await Invoice.countDocuments({ occurrence: { $exists: true } }), 1);
  });
});
