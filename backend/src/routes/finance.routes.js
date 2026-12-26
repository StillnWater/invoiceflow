import { workspace } from '../middleware/workspace.js';
import express from 'express';
import { Expense } from '../models/expense.model.js';
import { authMiddleware } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/role.middleware.js';
import { financialReport } from '../services/reports.js';
import { validationError } from '../utils/validation.js';

const router = express.Router();
router.use(authMiddleware, workspace('expenses'), requireRole('FREELANCER'));
const scope = req => ({ freelancer: req.user._id, currency: req.currency });
const formats = { 'application/pdf': '255044462d', 'image/png': '89504e470d0a1a0a', 'image/jpeg': 'ffd8ff' };

function updateExpense(expense, input) {
  const { date, amount, vendor, category, notes, attachment } = input;
  if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date || date > new Date().toISOString().slice(0, 10)) {
    throw validationError('Enter a valid expense date up to today');
  }
  if (!Number.isSafeInteger(amount) || amount <= 0) throw validationError('Enter a positive amount');
  Object.assign(expense, { date, amount, vendor, category, notes });
  if (attachment === null) {
    expense.receipt = undefined;
    expense.mime = undefined;
  } else if (attachment !== undefined) {
    const { mime, base64 } = attachment;
    if (!Object.hasOwn(formats, mime) || typeof base64 !== 'string') throw validationError('Use a PDF, JPEG or PNG');
    const bytes = Buffer.from(base64, 'base64');
    if (bytes.length > 3 * 1024 * 1024 || !bytes.subarray(0, 8).toString('hex').startsWith(formats[mime])) {
      throw validationError('Invalid receipt or larger than 3 MB');
    }
    expense.receipt = bytes;
    expense.mime = mime;
  }
}

const wrap = fn => (req, res, next) => fn(req, res).catch(next);
router.get('/reports', wrap(async (req, res) => res.json(await financialReport(scope(req), req.query.period))));
router.get('/expenses', wrap(async (req, res) => {
  res.json(await Expense.find(scope(req)).sort({ date: -1, _id: -1 }).lean());
}));
router.get('/expenses/:id/receipt', wrap(async (req, res) => {
  const expense = await Expense.findOne({ ...scope(req), _id: req.params.id }).select('+receipt');
  if (!expense?.receipt) return res.sendStatus(404);
  res.set('Cache-Control', 'private, no-store').attachment('Receipt-' + expense.id + '.' + expense.mime.split('/')[1])
    .type(expense.mime).send(expense.receipt);
}));
router.post('/expenses', wrap(async (req, res) => {
  const expense = new Expense(scope(req));
  updateExpense(expense, req.body);
  await expense.save();
  res.status(201).json({ id: expense.id });
}));
router.put('/expenses/:id', wrap(async (req, res) => {
  const expense = await Expense.findOne({ ...scope(req), _id: req.params.id });
  if (!expense) return res.sendStatus(404);
  updateExpense(expense, req.body);
  await expense.save();
  res.sendStatus(204);
}));
router.delete('/expenses/:id', wrap(async (req, res) => {
  const result = await Expense.deleteOne({ ...scope(req), _id: req.params.id });
  res.sendStatus(result.deletedCount ? 204 : 404);
}));
export default router;
