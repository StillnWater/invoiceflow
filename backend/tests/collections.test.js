import nodemailer from 'nodemailer';
import { it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { User } from '../src/models/user.model.js';
import { Client } from '../src/models/client.model.js';
import { Invoice } from '../src/models/invoice.model.js';
import { Payment } from '../src/models/payment.model.js';
import { runReminders } from '../src/services/reminders.js';
import { getInvoiceBalance } from '../src/services/ledger.service.js';

Object.assign(process.env, { JWT_SECRET: 'test_secret', NODE_ENV: 'test', EMAIL_USER: '', EMAIL_PASS: '' });
const { default: app } = await import('../src/app.js');
let owner, buyer, other, client, invoice;
async function account(role, name) {
  const user = await User.create({ name, email: name + '@example.test', passwordHash: 'test', role });
  const token = jwt.sign({ userId: user.id, role, tokenVersion: 0 }, process.env.JWT_SECRET);
  return { id: user.id, call: (method, path) => request(app)[method]('/api' + path).set('Authorization', 'Bearer ' + token) };
}
const receipts = [];
const sendMail = mock.fn(async message => { receipts.push(message); });
before(async () => {
  mock.method(nodemailer, 'createTransport', () => ({ sendMail }));
  await mongoose.connect(process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/invoiceflow_test');
  await mongoose.connection.dropDatabase();
  owner = await account('FREELANCER', 'Owner');
  buyer = await account('CLIENT', 'Buyer');
  other = await account('CLIENT', 'Other');
  client = await Client.create({ freelancer: owner.id, user: buyer.id, email: 'buyer@example.test', name: 'Buyer' });
  const result = await owner.call('post', '/invoices').send({ clientId: client.id,
    items: [{ description: 'Design', quantity: 1, unitPrice: 250 }], dueDate: '2030-05-10' }).expect(201);
  invoice = result.body.invoice._id;
  await owner.call('post', '/invoices/' + invoice + '/send').expect(200);
});
after(async () => { mock.restoreAll(); await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

it('scopes receipts and client analytics, including a partial payment', async () => {
  Object.assign(process.env, { EMAIL_USER: 'sender@example.test', EMAIL_PASS: 'mock' });
  const pay = amount => owner.call('post', '/invoices/' + invoice + '/payments')
    .send({ amount, method: 'CASH', idempotencyKey: 'manual' });
  await pay(30000).expect(400);
  assert.equal(receipts.length, 0);
  const result = await pay(5000).expect(200);
  await pay(5000).expect(200);
  assert.equal(receipts.length, 1);
  const [receipt] = receipts;
  assert.equal(receipt.to, client.email);
  assert.equal(receipt.subject, 'Payment received for invoice ' + (await Invoice.findById(invoice)).number);
  assert.match(receipt.text, /INR 50\.00/);
  assert.match(receipt.text, /Remaining balance: INR 200\.00/);
  assert.ok(receipt.text.includes(result.body.payment._id));
  Object.assign(process.env, { EMAIL_USER: '', EMAIL_PASS: '' });
  const path = '/payments/' + result.body.payment._id + '/receipt';
  await buyer.call('get', path).expect(200).expect('Content-Type', /pdf/);
  await owner.call('get', path).expect(200);
  await other.call('get', path).expect(404);
  await buyer.call('get', '/payments').expect(403);
  const profile = await owner.call('get', '/clients/' + client.id + '/profile').expect(200);
  assert.equal(profile.body.outstanding, 20000);
  assert.equal(profile.body.collected, 5000);
  assert.equal(profile.body.payments.length, 1);
});

it('sends once per reminder stage and stops after opt-out', async () => {
  const path = '/invoices/' + invoice + '/reminders';
  await owner.call('patch', path).send({ enabled: true }).expect(503);
  Object.assign(process.env, { EMAIL_USER: 'test', EMAIL_PASS: 'test' });
  await owner.call('patch', path).send({ enabled: true }).expect(200);
  const messages = [];
  const deliver = async message => { messages.push(message); return { sent: true }; };
  for (const date of ['06','07','08','10','11','12','17','18']) await runReminders(new Date('2030-05-' + date), deliver);
  assert.equal(messages.length, 4);
  assert.match(messages[0].text, /200.00/);
  await owner.call('patch', path).send({ enabled: false }).expect(200);
  assert.equal((await Invoice.findById(invoice)).reminders, false);
});

it('binds checkout to the client, validates capture and deduplicates signed callbacks and webhooks', async t => {
  const path = '/invoices/' + invoice;
  await buyer.call('post', path + '/checkout').expect(403);
  Object.assign(process.env, { PAYMENT_FREELANCER_ID: owner.id, UPI_ID: 'test@example',
    RAZORPAY_KEY_ID: 'test_key', RAZORPAY_KEY_SECRET: 'secret', RAZORPAY_WEBHOOK_SECRET: 'hook' });
  const info = await buyer.call('get', path).expect(200);
  assert.match(info.body.options.qr, /^data:image\/png/);
  await buyer.call('get', path + '/pdf').expect(200);
  const payment = { id: 'pay_test', order_id: 'order_test', status: 'authorized', amount: 20000, currency: 'INR' };
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (url.endsWith('/orders')) {
      assert.equal(JSON.parse(opts.body).amount, 20000);
      return Response.json({ id: 'order_test' });
    }
    return Response.json(payment);
  });
  await other.call('post', path + '/checkout').expect(403);
  await buyer.call('post', path + '/checkout').expect(200);
  const body = { razorpay_payment_id: payment.id, razorpay_order_id: payment.order_id };
  await buyer.call('post', path + '/confirm').send(body).expect(400);
  body.razorpay_signature = createHmac('sha256', 'secret').update('order_test|pay_test').digest('hex');
  await buyer.call('post', path + '/confirm').send(body).expect(409);
  assert.equal(await getInvoiceBalance(invoice), 20000);
  payment.status = 'captured';
  const event = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: payment } } });
  const notify = sig => request(app).post('/api/razorpay/webhook').type('json').set('x-razorpay-signature', sig).send(event);
  await notify('invalid').expect(400);
  assert.equal(receipts.length, 1);
  await notify(createHmac('sha256', 'hook').update(event).digest('hex')).expect(200);
  await buyer.call('post', path + '/confirm').send(body).expect(200);
  await notify(createHmac('sha256', 'hook').update(event).digest('hex')).expect(200);
  assert.equal(receipts.length, 2);
  assert.equal(receipts[1].to, client.email);
  assert.match(receipts[1].text, /INR 200\.00/);
  assert.match(receipts[1].text, /paid in full/);
  assert.match(receipts[1].text, /RAZORPAY/);
  assert.equal(await Payment.countDocuments({ method: 'RAZORPAY' }), 1);
  assert.equal(await getInvoiceBalance(invoice), 0);
  assert.equal((await Invoice.findById(invoice)).status, 'PAID');
  assert.equal((await buyer.call('get', path)).body.options.qr, undefined);
});

it('keeps a successful payment when SMTP fails and skips delivery without credentials', async () => {
  const result = await owner.call('post', '/invoices').send({ clientId: client.id,
    items: [{ description: 'Support', quantity: 1, unitPrice: 100 }], dueDate: '2030-05-10' }).expect(201);
  const id = result.body.invoice._id;
  await owner.call('post', '/invoices/' + id + '/send').expect(200);
  const pay = key => owner.call('post', '/invoices/' + id + '/payments')
    .send({ amount: 5000, method: 'UPI', idempotencyKey: key }).expect(200);
  const calls = sendMail.mock.callCount();
  sendMail.mock.mockImplementationOnce(async () => { throw new Error('Simulated SMTP failure'); });
  await pay('first');
  await pay('first');
  assert.equal(await getInvoiceBalance(id), 5000);
  assert.equal(sendMail.mock.callCount(), calls + 1);
  Object.assign(process.env, { EMAIL_USER: '', EMAIL_PASS: '' });
  await pay('second');
  assert.equal(await getInvoiceBalance(id), 0);
  assert.equal(sendMail.mock.callCount(), calls + 1);
});
