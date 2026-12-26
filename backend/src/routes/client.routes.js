import { collections } from '../controllers/collections.controller.js';
import { workspace } from '../middleware/workspace.js';
import express from 'express';
import {
  createClient,
  getClients,
  getClientById,
  updateClient,
  archiveClient,
} from '../controllers/client.controller.js';
import { getClientStatementController } from '../controllers/statement.controller.js';
import { authMiddleware } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/role.middleware.js';

const router = express.Router();

router.use(authMiddleware, workspace('clients'));
router.use(requireRole('FREELANCER'));

router.post('/', createClient);
router.get('/', getClients);
router.get('/:id/profile', collections);
router.get('/:id', getClientById);
router.put('/:id', updateClient);
router.patch('/:id/archive', archiveClient);
router.get('/:id/statement', getClientStatementController);

export default router;