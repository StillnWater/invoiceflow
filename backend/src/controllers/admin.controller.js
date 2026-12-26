import { User } from '../models/user.model.js';
import { Invoice } from '../models/invoice.model.js';
import { Payment } from '../models/payment.model.js';
import { LedgerEntry } from '../models/ledger.model.js';
import { parsePagination } from '../utils/validation.js';

export const adminOverview = async (req, res, next) => {
  try {
    const usersByRole = await User.aggregate([
      { $group: { _id: '$role', count: { $sum: 1 } } },
      { $project: { role: '$_id', count: 1, _id: 0 } },
    ]);

    const invoicesByStatus = await Invoice.aggregate([
      { $match: { currency: req.currency, status: { $ne: 'DRAFT' } } },
      { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$total' } } },
      { $project: { status: '$_id', count: 1, amount: 1, _id: 0 } },
    ]);

    // Money totals from the ledger (platform-wide, read-only)
    const ids = await Invoice.distinct('_id', { currency: req.currency });
    const entries = await LedgerEntry.find({ invoice: { $in: ids } }, 'type amount direction reverses');
    const chargeTotal = entries.filter(e => e.type === 'CHARGE' && !e.reverses).reduce((s, e) => s + e.amount, 0);
    const revDebit = entries.filter(e => e.type === 'REVERSAL' && e.direction === 'DEBIT').reduce((s, e) => s + e.amount, 0);
    const payTotal = entries.filter(e => e.type === 'PAYMENT' && e.direction === 'CREDIT' && !e.reverses).reduce((s, e) => s + e.amount, 0);
    const revCredit = entries.filter(e => e.type === 'REVERSAL' && e.direction === 'CREDIT').reduce((s, e) => s + e.amount, 0);

    res.json({
      usersByRole,
      invoicesByStatus,
      totalInvoiced: chargeTotal - revCredit,
      totalCollected: payTotal - revDebit,
    });
  } catch (error) {
    next(error);
  }
};

export const adminListUsers = async (req, res, next) => {
  try {
    const { search, role, status } = req.query;
    const { page, limit } = parsePagination(req.query);
    const query = {};

    // Whitelist scalar filter values (NoSQL operator objects rejected)
    if (role) {
      if (typeof role !== 'string' || !['FREELANCER', 'CLIENT', 'ADMIN'].includes(role)) {
        return res.status(400).json({ message: 'Invalid role filter' });
      }
      query.role = role;
    }
    if (status) {
      if (typeof status !== 'string' || !['ACTIVE', 'SUSPENDED'].includes(status)) {
        return res.status(400).json({ message: 'Invalid status filter' });
      }
      query.status = status;
    }
    if (search) {
      if (typeof search !== 'string') {
        return res.status(400).json({ message: 'Invalid search' });
      }
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { email: { $regex: escaped, $options: 'i' } },
      ];
    }

    const skip = (Number(page) - 1) * Number(limit);
    const [users, total] = await Promise.all([
      User.find(query).select('name email role status createdAt tokenVersion').sort({ createdAt: -1 }).skip(skip).limit(Number(limit)),
      User.countDocuments(query),
    ]);

    res.json({ users, total, page: Number(page), pages: Math.ceil(total / Number(limit)) });
  } catch (error) {
    next(error);
  }
};

export const adminSetUserStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!['ACTIVE', 'SUSPENDED'].includes(status)) {
      return res.status(400).json({ message: 'Status must be ACTIVE or SUSPENDED' });
    }

    const target = await User.findById(req.params.id);
    if (!target) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Guards: cannot suspend self or another admin
    if (target._id.toString() === req.user._id.toString()) {
      return res.status(400).json({ message: 'Cannot change your own status' });
    }
    if (target.role === 'ADMIN') {
      return res.status(400).json({ message: 'Cannot change another admin\'s status' });
    }

    target.status = status;
    // Bump tokenVersion so suspended users' existing tokens are rejected immediately
    if (status === 'SUSPENDED') {
      target.tokenVersion += 1;
    }
    await target.save();

    res.json({ message: `User ${status === 'SUSPENDED' ? 'suspended' : 'reactivated'}`, user: { id: target._id, status: target.status } });
  } catch (error) {
    next(error);
  }
};

export const adminListInvoices = async (req, res, next) => {
  try {
    const { status } = req.query;
    const { page, limit } = parsePagination(req.query);
    const query = {};
    if (status) {
      if (typeof status !== 'string' || !['DRAFT', 'SENT', 'PARTIALLY_PAID', 'PAID', 'VOID'].includes(status)) {
        return res.status(400).json({ message: 'Invalid status filter' });
      }
      query.status = status;
    }

    const skip = (Number(page) - 1) * Number(limit);
    const [invoices, total] = await Promise.all([
      Invoice.find(query)
        .populate('client', 'name email')
        .populate('freelancer', 'name email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(Number(limit)),
      Invoice.countDocuments(query),
    ]);

    res.json({ invoices, total, page: Number(page), pages: Math.ceil(total / Number(limit)) });
  } catch (error) {
    next(error);
  }
};