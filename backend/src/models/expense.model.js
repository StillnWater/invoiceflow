import mongoose from 'mongoose';
import { currencies } from '../utils/finance.js';

export const Expense = mongoose.model('Expense', new mongoose.Schema({
  freelancer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  vendor: { type: String, required: true, trim: true, maxlength: 120 },
  category: { type: String, required: true, trim: true, maxlength: 60 },
  date: { type: Date, required: true },
  currency: { type: String, enum: currencies, required: true },
  amount: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  notes: { type: String, maxlength: 500, default: '' },
  receipt: { type: Buffer, select: false },
  mime: String,
}, { timestamps: true }).index({ freelancer: 1, currency: 1, date: -1 }));
