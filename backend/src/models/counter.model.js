import mongoose from 'mongoose';

const counterSchema = new mongoose.Schema({
  freelancer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Freelancer is required'],
  },
  seq: {
    type: Number,
    default: 0,
  },
});

// Unique index
counterSchema.index({ freelancer: 1 }, { unique: true });

export const Counter = mongoose.model('Counter', counterSchema);