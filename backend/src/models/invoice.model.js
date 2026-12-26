import mongoose from 'mongoose';

const invoiceItemSchema = new mongoose.Schema({
  description: {
    type: String,
    required: [true, 'Item description is required'],
  },
  quantity: {
    type: Number,
    required: [true, 'Quantity is required'],
    min: [0.01, 'Quantity must be positive'],
  },
  unitPrice: {
    type: Number,
    required: [true, 'Unit price is required'],
    min: [0, 'Unit price cannot be negative'],
  },
}, { _id: false });

const invoiceSchema = new mongoose.Schema({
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
  number: {
    type: String,
    required: [true, 'Invoice number is required'],
  },
  items: [invoiceItemSchema],
  seller: { name: String, address: String, phone: String },
  subtotal: {
    type: Number,
    required: true,
    default: 0,
  },
  discountRate: { type: Number, default: 0, min: 0, max: 100 },
  discountAmount: { type: Number, default: 0 },
  terms: { type: String, maxlength: 500, default: '' },
  template: { type: String, enum: ['Classic', 'Indigo', 'Forest'], default: 'Classic' },
  logo: String,
  signature: String,
  frequency: { type: String, enum: ['none', 'weekly', 'monthly', 'yearly'], default: 'none' },
  nextRun: Date,
  reminders: { type: Boolean, default: false },
  reminderDates: [Date],
  reminderClaim: Date,
  occurrence: String,
  gst: { type: new mongoose.Schema({
    mode: String, supplierId: String, buyerId: String, supplierAddress: String,
    buyerAddress: String, place: String, code: String,
  }, { _id: false }), default: null },
  taxRate: {
    type: Number,
    min: 0,
    max: 100,
    default: 0,
  },
  taxAmount: {
    type: Number,
    default: 0,
  },
  total: {
    type: Number,
    required: true,
    default: 0,
  },
  currency: {
    type: String,
    default: 'INR',
  },
  issueDate: {
    type: Date,
    default: Date.now,
  },
  dueDate: {
    type: Date,
    required: [true, 'Due date is required'],
  },
  status: {
    type: String,
    enum: ['DRAFT', 'SENT', 'PARTIALLY_PAID', 'PAID', 'VOID'],
    default: 'DRAFT',
  },
  notes: {
    type: String,
    default: '',
  },
  sentAt: {
    type: Date,
    default: null,
  },
  voidedAt: {
    type: Date,
    default: null,
  },
}, {
  timestamps: true,
});

invoiceSchema.index({ occurrence: 1 }, { unique: true, sparse: true });
invoiceSchema.index({ nextRun: 1 });
invoiceSchema.index({ freelancer: 1, number: 1 }, { unique: true });
invoiceSchema.index({ freelancer: 1, client: 1 });
invoiceSchema.index({ freelancer: 1, status: 1 });

export const Invoice = mongoose.model('Invoice', invoiceSchema);