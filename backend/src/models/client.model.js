import mongoose from 'mongoose';

const clientSchema = new mongoose.Schema({
  freelancer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Freelancer is required'],
  },
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
  name: {
    type: String,
    required: [true, 'Client name is required'],
  },
  email: {
    type: String,
    required: [true, 'Client email is required'],
  },
  company: {
    type: String,
    default: '',
  },
  address: {
    type: String,
    default: '',
  },
  phone: {
    type: String,
    default: '',
  },
  archived: {
    type: Boolean,
    default: false,
  },
}, {
  timestamps: true,
});

// Compound index for unique freelancer+email combo
clientSchema.index({ freelancer: 1, email: 1 }, { unique: true, sparse: true });

export const Client = mongoose.model('Client', clientSchema);