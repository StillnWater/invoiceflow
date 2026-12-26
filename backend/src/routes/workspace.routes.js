import express from 'express';
import { authMiddleware } from '../middleware/auth.middleware.js';
import { workspace } from '../middleware/workspace.js';
import { Membership, Business, Preferences, Audit, permissions } from '../models/workspace.model.js';
import { User } from '../models/user.model.js';
import { Invoice } from '../models/invoice.model.js';
import { Client } from '../models/client.model.js';
import { Expense } from '../models/expense.model.js';
import { Payment } from '../models/payment.model.js';
import { currencyCode } from '../utils/finance.js';
import { draft } from '../services/drafting.js';

const router = express.Router();
const wrap = fn => (req,res,next) => fn(req,res).catch(next);
const identity = req => ({ owner: req.user._id, actor: req.actor._id });
const ownerOnly = (req,res,next) => req.user.role === 'FREELANCER' && !req.permissions ? next() : res.sendStatus(403);
router.use(authMiddleware, workspace('workspace'));

router.get('/', wrap(async (req,res) => {
  const owner = req.user._id;
  const freelancer = req.user.role === 'FREELANCER';
  const [business, preferences, teams, members] = await Promise.all([
    freelancer && Business.findOne({ owner }),
    Preferences.findOne(identity(req)),
    freelancer ? Membership.find({ member: req.actor._id }).populate('owner','name status') : [],
    freelancer && !req.permissions ? Membership.find({ owner }).populate('member','name email') : [],
  ]);
  res.json({ business: business || {}, hidden: preferences?.hidden || [], teams: teams.filter(t => t.owner?.status === 'ACTIVE'),
    members, permissions: req.permissions || permissions, owner: { id: req.user.id, name: req.user.name, email: req.user.email },
    shared: !!req.permissions, ai: !!process.env.OLLAMA_MODEL });
}));

router.put('/business', ownerOnly, wrap(async (req,res) => {
  const { name, phone, address, terms, currency, days } = req.body;
  if (![name, phone, address, terms].every(v => typeof v === 'string') || !Number.isInteger(days)) return res.sendStatus(400);
  const business = await Business.findOneAndUpdate({ owner: req.user._id },
    { $set: { name: name.trim(), address, phone, terms, days, currency: currencyCode(currency) } },
    { upsert: true, runValidators: true, returnDocument: 'after' });
  res.json(business);
}));

router.put('/members', ownerOnly, wrap(async (req,res) => {
  const { email, grants } = req.body;
  if (typeof email !== 'string' || !Array.isArray(grants) || grants.some(p => !permissions.includes(p))) return res.sendStatus(400);
  const member = await User.findOne({ email: email.trim().toLowerCase(), role: 'FREELANCER', status: 'ACTIVE' });
  if (!member || member.id === req.user.id) return res.status(400).json({ message: 'Choose another active freelancer account.' });
  await Membership.updateOne({ owner: req.user._id, member: member._id }, { $set: { permissions: [...new Set(grants)] } }, { upsert: true });
  res.sendStatus(204);
}));
router.delete('/members/:id', ownerOnly, wrap(async (req,res) => {
  await Membership.deleteOne({ owner: req.user._id, _id: req.params.id });
  res.sendStatus(204);
}));

router.patch('/preferences', wrap(async (req,res) => {
  const { hidden, read } = req.body;
  const list = hidden ?? read;
  if (!Array.isArray(list) || list.length > 100 || list.some(s => typeof s !== 'string' || s.length > 80)) return res.sendStatus(400);
  await Preferences.updateOne(identity(req), hidden != null ? { $set: { hidden } } :
    { $push: { read: { $each: read, $slice: -500 } } }, { upsert: true });
  res.sendStatus(204);
}));
router.post('/draft', wrap(async (req,res) => {
  if (req.user.role !== 'FREELANCER' || (req.permissions && !req.permissions.includes('billing'))) return res.sendStatus(403);
  res.json(await draft(req.user._id, req.body));
}));

async function invoiceScope(user) {
  if (user.role === 'FREELANCER') return { freelancer: user._id };
  const clients = await Client.find({ user: user._id }).select('freelancer');
  return { status: { $ne: 'DRAFT' }, $or: clients.length ? clients.map(c => ({ client: c._id, freelancer: c.freelancer })) : [{ _id: null }] };
}

router.get('/search', wrap(async (req,res) => {
  const q = req.query.q;
  if (typeof q !== 'string' || !q.trim() || q.length > 80) return res.json([]);
  const match = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const user = req.user;
  if (user.role === 'ADMIN') {
    const people = await User.find({ $or: [{ name: match }, { email: match }] }).select('name email').limit(10);
    return res.json(people.map(p => ({ label: p.name, detail: p.email, to: '/admin/users?q=' + encodeURIComponent(p.email) })));
  }
  const own = user.role === 'FREELANCER';
  const scope = await invoiceScope(user);
  const clients = own ? await Client.find({ freelancer: user._id, $or: [{ name: match }, { email: match }, { company: match }] }).limit(8) : [];
  const inv = await Invoice.find({ $and: [scope, { $or: [{ number: match }, { 'items.description': match },
    { client: { $in: clients.map(c => c._id) } }] }] }).sort({ createdAt: -1 }).limit(10).select('number currency status');
  const authorizedIds = await Invoice.distinct('_id', scope);
  const payments = await Payment.find({ invoice: { $in: authorizedIds }, reference: match })
    .select('invoice reference').limit(6);
  const expenses = own ? await Expense.find({ freelancer: user._id, currency: req.currency, vendor: match }).limit(5) : [];
  const path = own ? '/freelancer' : '/client';
  res.json([
    ...clients.map(c => ({ label: c.name, detail: 'Client', to: '/freelancer/clients/' + c.id })),
    ...inv.map(i => ({ label: i.number, detail: i.currency + ' · ' + i.status, to: path + '/invoices/' + i.id })),
    ...payments.map(p => ({ label: p.reference, detail: 'Payment', to: path + '/invoices/' + p.invoice })),
    ...expenses.map(e => ({ label: e.vendor, detail: 'Expense · ' + e.category, to: '/freelancer/expenses?q=' + encodeURIComponent(e.vendor) })),
  ]);
}));

router.get('/notifications', wrap(async (req,res) => {
  const owner = req.user;
  const events = [];
  if (owner.role === 'ADMIN') {
    const logs = await Audit.find({ status: { $gte: 400 } }).sort({ at: -1 }).limit(25);
    for (const l of logs) events.push({ id: l.id, label: l.method + ' ' + l.path + ' · ' + l.status, date: l.at, to: '/admin/audit' });
  } else {
    const scope = await invoiceScope(owner);
    const path = owner.role === 'CLIENT' ? '/client/invoices/' : '/freelancer/invoices/';
    const invoices = await Invoice.find(scope).select('number status dueDate createdAt sentAt occurrence').lean();
    const lookup = new Map(invoices.map(i => [String(i._id),i]));
    for (const i of invoices) {
      const late = ['SENT','PARTIALLY_PAID'].includes(i.status) && i.dueDate < new Date();
      if (!late && !i.sentAt && !i.occurrence) continue;
      events.push({ id: (late ? 'due:' : 'issued:') + i._id,
        label: i.number + (late ? ' is overdue' : i.sentAt ? ' was issued' : ' · recurring draft ready'),
        date: late ? i.dueDate : i.sentAt || i.createdAt, to: path + i._id });
    }
    const payments = await Payment.find({ invoice: { $in: invoices.map(i => i._id) } }).sort({ updatedAt: -1 }).limit(25);
    for (const p of payments) events.push({ id: p.id + p.status, date: p.updatedAt || p.paidOn,
      label: (p.status === 'REVERSED' ? 'Payment reversed · ' : 'Payment received · ') + lookup.get(String(p.invoice)).number, to: path + p.invoice });
  }
  const prefs = await Preferences.findOne(identity(req));
  res.json(events.sort((a,b) => b.date - a.date).slice(0, 40).map(e => ({ ...e, read: !!prefs?.read.includes(e.id) })));
}));

router.get('/audit', wrap(async (req,res) => {
  if (req.user.role !== 'ADMIN') return res.sendStatus(403);
  const filter = req.query.failed === 'true' ? { status: { $gte: 400 } } : {};
  const [events, active, failed, recent] = await Promise.all([
    Audit.find(filter).sort({ at: -1 }).limit(100).populate('actor owner', 'name email'),
    User.countDocuments({ status: 'ACTIVE' }), Audit.countDocuments({ status: { $gte: 400 }, at: { $gte: new Date(Date.now()-86400000) } }),
    Audit.countDocuments({ at: { $gte: new Date(Date.now()-86400000) } }),
  ]);
  res.json({ events, active, failed, recent });
}));
export default router;
