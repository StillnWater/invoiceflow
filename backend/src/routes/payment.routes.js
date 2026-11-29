import express from 'express';
import {
  recordPayment,
  getPayments,
  reversePayment,
} from '../controllers/payment.controller.js';

const router = express.Router();

// Routes will be mounted at /:id, so these are relative to invoice id
// POST /api/invoices/:id/payments  -> recordPayment
// GET /api/invoices/:id/payments   -> getPayments
// POST /api/payments/:id/reverse   -> reversePayment (standalone)

router.post('/', recordPayment);
router.get('/', getPayments);

export default router;