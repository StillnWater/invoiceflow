import { toggleReminders } from '../services/reminders.js';
import { startCheckout, confirmCheckout } from '../services/checkout.js';
import { workspace } from '../middleware/workspace.js';
import express from 'express';
import {
  createInvoice,
  getInvoices,
  getInvoiceById,
  updateInvoice,
  deleteInvoice,
  sendInvoice,
  stopSchedule,
  voidInvoice,
} from '../controllers/invoice.controller.js';
import { recordPayment, getPayments, reversePayment } from '../controllers/payment.controller.js';
import { getInvoicePdf } from '../controllers/pdf.controller.js';
import { authMiddleware } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/role.middleware.js';

const router = express.Router();

router.use(authMiddleware);
router.post('/:id/payments', workspace('payments'), requireRole('FREELANCER'), recordPayment);
router.post('/payments/:id/reverse', workspace('payments'), requireRole('FREELANCER'), reversePayment);
router.use(workspace('billing'));

router.patch('/:id/reminders', requireRole('FREELANCER'), toggleReminders);
router.post('/:id/checkout', requireRole('CLIENT'), startCheckout);
router.post('/:id/confirm', requireRole('CLIENT'), confirmCheckout);

// Invoice CRUD
router.post('/', requireRole('FREELANCER'), createInvoice);
router.get('/', getInvoices);
router.get('/:id', getInvoiceById);
router.put('/:id', requireRole('FREELANCER'), updateInvoice);
router.delete('/:id', requireRole('FREELANCER'), deleteInvoice);

router.post('/:id/stop', requireRole('FREELANCER'), stopSchedule);

// Send and void
router.post('/:id/send', requireRole('FREELANCER'), sendInvoice);
router.post('/:id/void', requireRole('FREELANCER'), voidInvoice);

// PDF
router.get('/:id/pdf', getInvoicePdf);

// Payments - on invoice
router.get('/:id/payments', getPayments);


export default router;