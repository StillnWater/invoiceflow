import mongoose from 'mongoose';

const user = { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true };
export const permissions = ['billing', 'clients', 'payments', 'expenses'];
export const Membership = mongoose.model('Membership', new mongoose.Schema({
  owner: user, member: user, permissions: [{ type: String, enum: permissions }],
}, { timestamps: true }).index({ owner: 1, member: 1 }, { unique: true }));
export const Business = mongoose.model('Business', new mongoose.Schema({
  owner: { ...user, unique: true },
  name: { type: String, maxlength: 100 }, address: { type: String, maxlength: 300 },
  phone: { type: String, maxlength: 40 }, terms: { type: String, maxlength: 500 },
  currency: String, days: { type: Number, min: 0, max: 365 },
}));
export const Preferences = mongoose.model('Preferences', new mongoose.Schema({
  actor: user, owner: user, read: [String], hidden: [String],
}).index({ actor: 1, owner: 1 }, { unique: true }));
export const Audit = mongoose.model('Audit', new mongoose.Schema({
  actor: user, owner: user, method: String, path: String, status: Number,
  at: { type: Date, default: Date.now, index: true },
}));
