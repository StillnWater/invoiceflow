import express from 'express';
import {
  adminOverview,
  adminListUsers,
  adminSetUserStatus,
  adminListInvoices,
} from '../controllers/admin.controller.js';
import { authMiddleware } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/role.middleware.js';

const router = express.Router();

router.use(authMiddleware);
router.use(requireRole('ADMIN'));

router.get('/overview', adminOverview);
router.get('/users', adminListUsers);
router.patch('/users/:id/status', adminSetUserStatus);
router.get('/invoices', adminListInvoices);

export default router;