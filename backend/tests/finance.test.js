import { it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { Client } from '../src/models/client.model.js';
import { User } from '../src/models/user.model.js';
import { financialReport } from '../src/services/reports.js';

Object.assign(process.env, { JWT_SECRET: 'local_test', NODE_ENV: 'test', EMAIL_USER: '', EMAIL_PASS: '' });
const { default: app } = await import('../src/app.js');
let owner, client, other, buyer;
const day = 86400000;
const date = offset => new Date(Date.now() + offset * day).toISOString().slice(0, 10);
async function account(name, role = 'FREELANCER') {
  const user = await User.create({ name, email: name + '@example.test', passwordHash: 'test', role });
  const token = jwt.sign({ userId: user.id, role, tokenVersion: 0 }, process.env.JWT_SECRET);
  return { id: user._id, call: (method, path, code = 'INR') => request(app)[method]('/api' + path)
    .set('Cookie', 'token=' + token).set('X-Currency', code) };
}
before(async () => {
  await mongoose.connect(process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/invoiceflow_test');
  await mongoose.connection.dropDatabase();
  owner = await account('Owner');
  other = await account('Other');
  buyer = await account('Buyer', 'CLIENT');
  client = await Client.create({ freelancer: owner.id, user: buyer.id, name: 'Buyer', email: 'buyer@example.test' });
});
after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

const gst = { mode: 'local', supplierId: '27ABCDE1234F1Z5', supplierAddress: 'Mumbai', buyerAddress: 'Pune', place: 'Maharashtra 27', code: '998314' };
function draft(currency, offset) {
  return { currency, clientId: client.id, items: [{ description: 'Development', quantity: 1, unitPrice: 100 }],
    taxRate: 18, dueDate: date(offset), gst: currency === 'INR' ? gst : null };
}

it('rejects invalid invoice currency and GST combinations', async () => {
  await owner.call('post', '/invoices').send(draft('XXX', 1)).expect(400);
  await owner.call('post', '/invoices').send({ ...draft('EUR', 1), gst }).expect(400);
  await owner.call('post', '/invoices').send({ ...draft('INR', 1), gst: { ...gst, code: 'bad' } }).expect(400);
  await owner.call('get', '/finance/reports?period=2026-13').expect(400);
});

it('keeps receipts private and supports replacement, removal and deletion', async () => {
  const path = '/finance/expenses';
  const input = { vendor: 'Vendor', category: 'Software', date: date(-1), amount: 1900 };
  const attachment = { mime: 'application/pdf', base64: Buffer.from('%PDF-test').toString('base64') };
  await buyer.call('get', path).expect(403);
  await owner.call('post', path).send({ ...input, amount: -1 }).expect(400);
  await owner.call('post', path).send({ ...input, attachment: { ...attachment, mime: 'image/png' } }).expect(400);
  const { body } = await owner.call('post', path).send({ ...input, attachment }).expect(201);
  const url = path + '/' + body.id;
  await owner.call('get', url + '/receipt').expect(200);
  await other.call('get', url + '/receipt').expect(404);
  await other.call('delete', url).expect(404);
  await owner.call('get', url + '/receipt', 'EUR').expect(404);
  assert.equal((await owner.call('get', path)).body[0].receipt, undefined);
  await owner.call('put', url).send({ ...input, amount: 2000, attachment: null }).expect(204);
  await owner.call('get', url + '/receipt').expect(404);
  await owner.call('delete', url).expect(204);
});

it('isolates currencies, excludes tax from profit and ages only outstanding balances', async () => {
  const ids = [];
  for (const [code, offset] of [['INR', -31], ['USD', 30], ['INR', 1]]) {
    const { body: { invoice } } = await owner.call('post', '/invoices').send(draft(code, offset)).expect(201);
    ids.push(invoice._id);
    await owner.call('post', '/invoices/' + invoice._id + '/send').expect(200);
  }
  await owner.call('post', '/finance/expenses').send({ vendor: 'Studio', category: 'Office', amount: 2400, date: date(0) }).expect(201);
  await owner.call('post', '/finance/expenses', 'USD').send({ vendor: 'Studio', category: 'Office', amount: 900, date: date(-1) }).expect(201);
  const { body: { payment } } = await owner.call('post', '/invoices/' + ids[0] + '/payments')
    .send({ method: 'CASH', amount: 1800, idempotencyKey: 'finance' }).expect(200);
  const report = async currency => (await owner.call('get', '/finance/reports?period=' + date(0).slice(0, 7), currency).expect(200)).body;
  const inr = await report('INR');
  assert.deepEqual(inr.totals, { revenue: 20000, tax: 3600, expenses: 2400, collected: 1800, profit: 17600 });
  assert.deepEqual(inr.ageing[0].amounts, [11800, 0, 10000, 0, 0]);
  assert.equal(inr.forecast[0].incoming, 11800);
  const usd = await report('USD');
  assert.equal(usd.forecast[1].incoming, 11800);
  assert.equal(usd.forecast[0].outgoing, 300);
  assert.equal(usd.totals.revenue, 10000);
  assert.equal((await owner.call('get','/analytics/summary','USD')).body.kpis.outstanding, 11800);
  assert.equal((await owner.call('get','/clients/' + client.id + '/statement','USD')).body.closingBalance, 11800);
  assert.equal((await owner.call('get','/payments','INR')).body.outstanding, 21800);
  await owner.call('post','/invoices/payments/' + payment._id + '/reverse').expect(200);
  await owner.call('post','/invoices/' + ids[0] + '/void').expect(200);
  const year = await financialReport({ freelancer: owner.id, currency: 'INR' }, date(0).slice(0,4));
  assert.equal(year.rows.length, 12);
  assert.equal(year.totals.profit, 7600);
  assert.equal(year.totals.collected, 0);
  assert.equal(year.ageing[0].total, 11800);
});
