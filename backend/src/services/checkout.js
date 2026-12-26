import mongoose from 'mongoose';
import { createHmac, timingSafeEqual } from 'node:crypto';
import QRCode from 'qrcode';
import { Invoice } from '../models/invoice.model.js';
import { Client } from '../models/client.model.js';
import { getInvoiceBalance } from './ledger.service.js';
import { applyPayment } from './payment.service.js';
import { withLock } from '../utils/lock.js';

const Order = mongoose.model('CheckoutOrder', new mongoose.Schema({
  _id: String, invoice: mongoose.Schema.Types.ObjectId, amount: Number, key: String,
  settled: Boolean,
}, { timestamps: true }));

const merchant = invoice => String(invoice.freelancer?._id || invoice.freelancer) === process.env.PAYMENT_FREELANCER_ID;
const enabled = invoice => merchant(invoice) && invoice.currency === 'INR' &&
  ['SENT', 'PARTIALLY_PAID'].includes(invoice.status);
const configured = () => Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

export async function paymentOptions(invoice, amount) {
  if (!enabled(invoice) || amount <= 0) return {};
  const upi = process.env.UPI_ID;
  const options = { razorpay: configured() };
  if (upi && /^[\w.-]+@[\w.-]+$/.test(upi)) {
    const fields = new URLSearchParams({ pa: upi, pn: invoice.freelancer.name, am: (amount / 100).toFixed(2),
      cu: 'INR', tn: invoice.number });
    options.upi = upi;
    options.qr = await QRCode.toDataURL('upi://pay?' + fields.toString().replaceAll('+', '%20'), { width: 280 });
  }
  return options;
}

async function gateway(path, body) {
  const auth = Buffer.from(process.env.RAZORPAY_KEY_ID + ':' + process.env.RAZORPAY_KEY_SECRET).toString('base64');
  const response = await fetch('https://api.razorpay.com/v1/' + path, {
    method: body ? 'POST' : 'GET', headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) fail(502, 'Razorpay is unavailable');
  return response.json();
}

async function ownedInvoice(req) {
  const invoice = await Invoice.findById(req.params.id);
  if (!invoice || !merchant(invoice) || !configured() ||
      !await Client.exists({ _id: invoice.client, user: req.user._id, freelancer: invoice.freelancer })) {
    fail(403, 'Checkout unavailable');
  }
  return invoice;
}

export async function startCheckout(req, res, next) {
  try {
    await withLock('invoice-' + req.params.id.toLowerCase(), async () => {
      const invoice = await ownedInvoice(req);
      const amount = await getInvoiceBalance(invoice._id);
      if (!enabled(invoice) || amount <= 0) fail(409, 'No payable balance');
      const key = process.env.RAZORPAY_KEY_ID;
      const fields = { invoice: invoice._id, amount, key, settled: false };
      let order = await Order.findOne(fields);
      if (!order) {
        const created = await gateway('orders', { amount, currency: 'INR', receipt: invoice.id });
        order = await Order.create({ ...fields, _id: created.id });
      }
      res.json({ key, order_id: order.id, amount, currency: 'INR', description: invoice.number });
    });
  } catch (err) { next(err); }
}

function verify(secret, data, signature) {
  if (!secret || typeof signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature) ||
      !timingSafeEqual(createHmac('sha256', secret).update(data).digest(), Buffer.from(signature, 'hex'))) {
    fail(400, 'Invalid payment signature');
  }
}

async function settle(order, payment) {
  if (!payment || payment.order_id !== order.id || payment.status !== 'captured' ||
      payment.currency !== 'INR' || payment.amount !== order.amount || !/^pay_[a-zA-Z0-9]+$/.test(payment.id)) {
    fail(409, 'Payment not confirmed. Check payment history before retrying.');
  }
  const invoice = await Invoice.findById(order.invoice);
  if (!invoice || !merchant(invoice) || order.key !== process.env.RAZORPAY_KEY_ID) fail(403, 'Merchant mismatch');
  await applyPayment({ invoiceId: invoice.id, freelancer: invoice.freelancer, method: 'RAZORPAY',
    amount: order.amount, reference: payment.id, idempotencyKey: 'gateway:' + payment.id });
  await Order.updateOne({ _id: order.id }, { settled: true });
}

export async function confirmCheckout(req, res, next) {
  try {
    const invoice = await ownedInvoice(req);
    const { razorpay_payment_id: id, razorpay_order_id: orderId, razorpay_signature: signature } = req.body;
    if (typeof orderId !== 'string' || typeof id !== 'string' || !/^pay_[a-zA-Z0-9]+$/.test(id)) fail(400, 'Invalid checkout');
    const order = await Order.findOne({ _id: orderId, invoice: invoice._id });
    if (!order) fail(404, 'Unknown order');
    verify(process.env.RAZORPAY_KEY_SECRET, order.id + '|' + id, signature);
    const payment = await gateway('payments/' + id);
    if (payment.id !== id) fail(409, 'Payment mismatch');
    await settle(order, payment);
    res.json({ paid: true });
  } catch (err) { next(err); }
}

export async function webhook(req, res, next) {
  try {
    if (!configured() || !process.env.RAZORPAY_WEBHOOK_SECRET) return res.sendStatus(404);
    verify(process.env.RAZORPAY_WEBHOOK_SECRET, req.body, req.get('x-razorpay-signature'));
    const event = JSON.parse(req.body.toString());
    if (event.event === 'payment.captured') {
      const payment = event.payload.payment.entity;
      const order = await Order.findById(payment.order_id);
      if (order) await settle(order, payment);
    }
    res.sendStatus(200);
  } catch (err) { next(err); }
}
