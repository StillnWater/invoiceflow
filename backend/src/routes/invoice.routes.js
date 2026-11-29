import express from 'express';
import {
  createInvoice,
  getInvoices,
  getInvoiceById,
  updateInvoice,
  deleteInvoice,
  sendInvoice,
  voidInvoice,
} from '../controllers/invoice.controller.js';
import { recordPayment, getPayments, reversePayment } from '../controllers/payment.controller.js';
import { getInvoicePdf } from '../controllers/pdf.controller.js';
import { authMiddleware } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/role.middleware.js';

const router = express.Router();

router.use(authMiddleware);

// Invoice CRUD
router.post('/', requireRole('FREELANCER'), createInvoice);
router.get('/', getInvoices);
router.get('/:id', getInvoiceById);
router.put('/:id', requireRole('FREELANCER'), updateInvoice);
router.delete('/:id', requireRole('FREELANCER'), deleteInvoice);

// Send and void
router.post('/:id/send', requireRole('FREELANCER'), sendInvoice);
router.post('/:id/void', requireRole('FREELANCER'), voidInvoice);

// PDF
router.get('/:id/pdf', getInvoicePdf);

// Payments - on invoice
router.post('/:id/payments', requireRole('FREELANCER'), recordPayment);
router.get('/:id/payments', requireRole('FREELANCER'), getPayments);

// Payment reversal - standalone
router.post('/payments/:id/reverse', requireRole('FREELANCER'), reversePayment);

export default router;