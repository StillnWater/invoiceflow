import mongoose from 'mongoose';

const paymentSchema = new mongoose.Schema({
  invoice: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Invoice',
    required: [true, 'Invoice is required'],
  },
  recordedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Recorded by is required'],
  },
  amount: {
    type: Number,
    required: [true, 'Amount is required'],
    min: [1, 'Amount must be at least 1'],
    validate: { validator: Number.isSafeInteger, message: 'Amount must be integer paise' },
  },
  method: {
    type: String,
    enum: ['CASH', 'BANK_TRANSFER', 'UPI', 'CARD', 'OTHER', 'RAZORPAY'],
    required: [true, 'Payment method is required'],
  },
  reference: {
    type: String,
    default: '',
  },
  paidOn: {
    type: Date,
    default: Date.now,
  },
  idempotencyKey: {
    type: String,
    unique: true,
    sparse: true,
  },
  status: {
    type: String,
    enum: ['COMPLETED', 'REVERSED'],
    default: 'COMPLETED',
  },
}, {
  timestamps: true,
});

// Indexes
paymentSchema.index({ invoice: 1, idempotencyKey: 1 });
paymentSchema.index({ recordedBy: 1 });

export const Payment = mongoose.model('Payment', paymentSchema);