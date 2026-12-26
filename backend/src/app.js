import workspaceRoutes from './routes/workspace.routes.js';
import { workspace } from './middleware/workspace.js';
import { webhook } from './services/checkout.js';
import { collections, receipt } from './controllers/collections.controller.js';
import { authMiddleware } from './middleware/auth.middleware.js';
import { requireRole } from './middleware/role.middleware.js';
import financeRoutes from './routes/finance.routes.js';
import { currencyCode } from './utils/finance.js';
import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import cookieParser from 'cookie-parser';
import { errorMiddleware } from './middleware/error.middleware.js';
import authRoutes from './routes/auth.routes.js';
import clientRoutes from './routes/client.routes.js';
import invoiceRoutes from './routes/invoice.routes.js';
import analyticsRoutes from './routes/analytics.routes.js';
import adminRoutes from './routes/admin.routes.js';

const app = express();

// Security middleware
app.use(helmet());
app.use(cors({
  origin: process.env.CORS_ORIGIN,
  credentials: true,
}));
app.use(rateLimit({
  windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_MAX) || 100,
  standardHeaders: true,
  legacyHeaders: false,
}));

app.post('/api/razorpay/webhook', express.raw({ type: 'application/json' }), webhook);
app.use('/api', (req, res, next) => {
  req.currency = currencyCode(req.get('X-Currency'));
  next();
});
app.use(cookieParser());
app.use('/api/finance', express.json({ limit: '4300kb' }), financeRoutes);
// Body parsing
app.use('/api/invoices', express.json({ limit: '512kb' }));
app.use(express.json());

// Health check
app.get('/health', (req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected ? 200 : 503).json({ status: connected ? 'ok' : 'unavailable', db: connected ? 'connected' : 'disconnected' });
});

// Root redirect
app.get('/', (req, res) => {
  res.json({ message: 'InvoiceFlow API', status: 'running' });
});

// API routes
app.use('/api/workspace', workspaceRoutes);
app.get('/api/payments', authMiddleware, workspace('payments'), requireRole('FREELANCER'), collections);
app.get('/api/payments/:id/receipt', authMiddleware, workspace('payments'), requireRole('FREELANCER', 'CLIENT'), receipt);
app.use('/api/auth', authRoutes);
app.use('/api/clients', clientRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/admin', adminRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ message: 'Not found' });
});

// Error handler
app.use(errorMiddleware);

export default app;