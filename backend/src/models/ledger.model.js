import mongoose from 'mongoose';

const ledgerEntrySchema = new mongoose.Schema({
  freelancer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Freelancer is required'],
  },
  client: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Client',
    required: [true, 'Client is required'],
  },
  invoice: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Invoice',
    default: null,
  },
  payment: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Payment',
    default: null,
  },
  type: {
    type: String,
    enum: ['CHARGE', 'PAYMENT', 'REVERSAL'],
    required: [true, 'Ledger entry type is required'],
  },
  amount: {
    type: Number,
    required: [true, 'Amount is required'],
    min: [1, 'Amount must be at least 1'],
    validate: { validator: Number.isSafeInteger, message: 'Amount must be integer paise' },
  },
  direction: {
    type: String,
    enum: ['DEBIT', 'CREDIT'],
    required: [true, 'Direction is required'],
  },
  reverses: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'LedgerEntry',
    default: null,
  },
  memo: {
    type: String,
    required: [true, 'Memo is required'],
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

// Indexes for efficient querying
ledgerEntrySchema.index({ freelancer: 1, client: 1 });
ledgerEntrySchema.index({ invoice: 1, type: 1 });
ledgerEntrySchema.index({ payment: 1 });
ledgerEntrySchema.index({ reverses: 1 });

// Immutability hooks - prevent updates and deletes
ledgerEntrySchema.pre(['updateOne', 'updateMany', 'findOneAndUpdate'], function () {
  throw new Error('LedgerEntry update not allowed - ledger entries are immutable');
});

ledgerEntrySchema.pre(['deleteOne', 'deleteMany', 'findOneAndDelete'], function () {
  throw new Error('LedgerEntry delete not allowed - ledger entries are immutable');
});

// Prevent save on existing documents
ledgerEntrySchema.pre('save', function () {
  if (!this.isNew) {
    throw new Error('LedgerEntry save not allowed on existing document');
  }
});

export const LedgerEntry = mongoose.model('LedgerEntry', ledgerEntrySchema);