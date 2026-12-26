import { workspace } from '../middleware/workspace.js';
import express from 'express';
import { getAnalytics } from '../controllers/analytics.controller.js';
import { authMiddleware } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/role.middleware.js';

const router = express.Router();

router.use(authMiddleware, workspace('analytics'));
router.use(requireRole('FREELANCER'));

router.get('/summary', getAnalytics);

export default router;