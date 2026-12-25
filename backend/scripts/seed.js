import dotenv from 'dotenv';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { User } from '../src/models/user.model.js';
import { Client } from '../src/models/client.model.js';
import { Invoice } from '../src/models/invoice.model.js';
import { Payment } from '../src/models/payment.model.js';
import { LedgerEntry } from '../src/models/ledger.model.js';
import { calculateTotals } from '../src/services/invoice.service.js';

dotenv.config();

const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/invoiceflow';

const demoUsers = [
  { name: 'Admin User', email: 'admin@invoiceflow.test', role: 'ADMIN', password: 'admin123' },
  { name: 'Alice Freelancer', email: 'alice@invoiceflow.test', role: 'FREELANCER', password: 'freelancer123' },
  { name: 'Bob Client', email: 'bob@invoiceflow.test', role: 'CLIENT', password: 'client123' },
];

const addDays = (date, days) => {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
};

const clientFixtures = [
  {
    key: 'northstar',
    name: 'Northstar Analytics',
    email: 'accounts@northstaranalytics.test',
    company: 'Northstar Analytics',
    phone: '9876501201',
    address: 'Indiranagar, Bengaluru, Karnataka',
  },
  {
    key: 'pixel',
    name: 'Pixel & Co.',
    email: 'hello@pixelco.test',
    company: 'Pixel & Co. Creative Studio',
    phone: '9876501202',
    address: 'Koramangala, Bengaluru, Karnataka',
  },
  {
    key: 'redwood',
    name: 'Redwood Labs',
    email: 'finance@redwoodlabs.test',
    company: 'Redwood Labs',
    phone: '9876501203',
    address: 'Hitech City, Hyderabad, Telangana',
  },
  {
    key: 'mira',
    name: 'Mira Creative Studio',
    email: 'studio@miracreative.test',
    company: 'Mira Creative Studio',
    phone: '9876501204',
    address: 'Pune, Maharashtra',
  },
];

const invoiceFixtures = [
  {
    number: 'DEMO-2026-001', client: 'bob', issueDaysAgo: 156, dueDaysFromNow: -126,
    status: 'PAID', paidRatio: 1, paymentDaysAfterIssue: 18,
    items: [{ description: 'Brand identity and design system', quantity: 1, unitPrice: 42000 }],
  },
  {
    number: 'DEMO-2026-002', client: 'northstar', issueDaysAgo: 126, dueDaysFromNow: -96,
    status: 'PAID', paidRatio: 1, paymentDaysAfterIssue: 24,
    items: [
      { description: 'Dashboard UX and frontend implementation', quantity: 1, unitPrice: 68000 },
      { description: 'Deployment and handover', quantity: 1, unitPrice: 12000 },
    ],
  },
  {
    number: 'DEMO-2026-003', client: 'bob', issueDaysAgo: 83, dueDaysFromNow: -53,
    status: 'PAID', paidRatio: 1, paymentDaysAfterIssue: 21,
    items: [{ description: 'Website redesign — phase one', quantity: 1, unitPrice: 55000 }],
  },
  {
    number: 'DEMO-2026-004', client: 'pixel', issueDaysAgo: 55, dueDaysFromNow: 5,
    status: 'PARTIALLY_PAID', paidRatio: 0.45, paymentDaysAfterIssue: 14,
    items: [
      { description: 'E-commerce storefront development', quantity: 1, unitPrice: 74000 },
      { description: 'Product catalogue setup', quantity: 1, unitPrice: 16000 },
    ],
  },
  {
    number: 'DEMO-2026-005', client: 'bob', issueDaysAgo: 32, dueDaysFromNow: -2,
    status: 'SENT', paidRatio: 0,
    items: [{ description: 'Website maintenance and support', quantity: 1, unitPrice: 18000 }],
  },
  {
    number: 'DEMO-2026-006', client: 'redwood', issueDaysAgo: 19, dueDaysFromNow: 11,
    status: 'PARTIALLY_PAID', paidRatio: 0.6, paymentDaysAfterIssue: 8,
    items: [
      { description: 'Internal operations portal', quantity: 1, unitPrice: 52000 },
      { description: 'API integration', quantity: 1, unitPrice: 24000 },
    ],
  },
  {
    number: 'DEMO-2026-007', client: 'bob', issueDaysAgo: 10, dueDaysFromNow: 20,
    status: 'SENT', paidRatio: 0,
    items: [{ description: 'Website redesign — phase two', quantity: 1, unitPrice: 36000 }],
  },
  {
    number: 'DEMO-2026-008', client: 'mira', issueDaysAgo: 4, dueDaysFromNow: 26,
    status: 'DRAFT', paidRatio: 0,
    items: [
      { description: 'Portfolio website concept', quantity: 1, unitPrice: 28000 },
      { description: 'Content and image optimisation', quantity: 1, unitPrice: 9000 },
    ],
  },
  {
    number: 'DEMO-2026-009', client: 'bob', issueDaysAgo: 25, dueDaysFromNow: 5,
    status: 'PARTIALLY_PAID', paidRatio: 0.35, paymentDaysAfterIssue: 12,
    items: [{ description: 'Content strategy and SEO setup', quantity: 1, unitPrice: 26000 }],
  },
];

const seed = async () => {
  const reset = process.argv.includes('--reset');
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo seeding is not permitted in production');
  }
  if (reset && process.env.INVOICEFLOW_ALLOW_DEMO_RESET !== 'true') {
    throw new Error('Set INVOICEFLOW_ALLOW_DEMO_RESET=true only for a disposable development database');
  }

  try {
    await mongoose.connect(MONGO_URI);
    console.log('Connected to MongoDB');

    if (reset) {
      console.log('Resetting demo database records...');
      await Promise.all([
        User.deleteMany({}),
        Client.deleteMany({}),
        Invoice.deleteMany({}),
        Payment.deleteMany({}),
        LedgerEntry.collection.deleteMany({}),
      ]);
    }

    for (const user of demoUsers) {
      const existing = await User.findOne({ email: user.email });
      if (existing) {
        console.log(`User ${user.email} already exists`);
        continue;
      }

      const passwordHash = await bcrypt.hash(user.password, 10);
      await User.create({
        name: user.name,
        email: user.email,
        passwordHash,
        role: user.role,
      });
      console.log(`Created user: ${user.email} (${user.role})`);
    }

    const alice = await User.findOne({ email: 'alice@invoiceflow.test' });
    const bob = await User.findOne({ email: 'bob@invoiceflow.test' });

    if (!alice || !bob) {
      throw new Error('Demo freelancer or client account is missing');
    }

    // Keep Bob linked to exactly one client record so the client role sees only Bob's invoices.
    let bobClient = await Client.findOne({ user: bob._id });
    if (!bobClient) {
      bobClient = await Client.findOne({ freelancer: alice._id, email: bob.email });
    }
    if (!bobClient) {
      bobClient = await Client.create({
        freelancer: alice._id,
        user: bob._id,
        name: 'Bob Client',
        email: bob.email,
        company: 'Test Company',
        phone: '9999999999',
        address: 'Bengaluru, Karnataka',
      });
      console.log('Created client record: Bob Client');
    } else if (!bobClient.user) {
      bobClient.user = bob._id;
      await bobClient.save();
    }

    const clientsByKey = { bob: bobClient };
    for (const fixture of clientFixtures) {
      let client = await Client.findOne({ freelancer: alice._id, email: fixture.email });
      if (!client) {
        client = await Client.create({
          freelancer: alice._id,
          name: fixture.name,
          email: fixture.email,
          company: fixture.company,
          phone: fixture.phone,
          address: fixture.address,
        });
        console.log(`Created demo client: ${fixture.name}`);
      }
      clientsByKey[fixture.key] = client;
    }

    const today = new Date();
    for (const fixture of invoiceFixtures) {
      const client = clientsByKey[fixture.client];
      if (!client) throw new Error(`Missing demo client mapping: ${fixture.client}`);

      const issueDate = addDays(today, -fixture.issueDaysAgo);
      const dueDate = addDays(today, fixture.dueDaysFromNow);
      let invoice = await Invoice.findOne({ freelancer: alice._id, number: fixture.number });

      if (!invoice) {
        const taxRate = 18;
        const { subtotal, taxAmount, total } = calculateTotals(fixture.items, taxRate);
        invoice = await Invoice.create({
          freelancer: alice._id,
          client: client._id,
          number: fixture.number,
          items: fixture.items,
          subtotal,
          taxRate,
          taxAmount,
          total,
          currency: 'INR',
          issueDate,
          dueDate,
          status: fixture.status,
          sentAt: fixture.status === 'DRAFT' ? null : issueDate,
          notes: 'Sample data created by the InvoiceFlow demo seeder.',
        });
        console.log(`Created demo invoice: ${fixture.number}`);
      }

      // Ledger entries are the source of truth for balances and analytics.
      if (fixture.status !== 'DRAFT') {
        let charge = await LedgerEntry.findOne({ invoice: invoice._id, type: 'CHARGE' });
        if (!charge) {
          charge = await LedgerEntry.create({
            freelancer: alice._id,
            client: client._id,
            invoice: invoice._id,
            type: 'CHARGE',
            amount: invoice.total,
            direction: 'DEBIT',
            memo: `Demo charge for ${invoice.number}`,
            createdAt: issueDate,
          });
        }

        if (fixture.paidRatio > 0) {
          const idempotencyKey = `invoiceflow-demo-${fixture.number}`;
          let payment = await Payment.findOne({ idempotencyKey });
          const paidOn = addDays(issueDate, fixture.paymentDaysAfterIssue || 1);
          const amount = Math.min(invoice.total, Math.round(invoice.total * fixture.paidRatio));

          if (!payment) {
            payment = await Payment.create({
              invoice: invoice._id,
              recordedBy: alice._id,
              amount,
              method: fixture.number.endsWith('2') ? 'BANK_TRANSFER' : 'UPI',
              reference: `DEMO-${fixture.number}`,
              paidOn,
              idempotencyKey,
              status: 'COMPLETED',
            });
          }

          const paymentEntry = await LedgerEntry.findOne({ payment: payment._id, type: 'PAYMENT' });
          if (!paymentEntry) {
            await LedgerEntry.create({
              freelancer: alice._id,
              client: client._id,
              invoice: invoice._id,
              payment: payment._id,
              type: 'PAYMENT',
              amount: payment.amount,
              direction: 'CREDIT',
              memo: `Demo payment for ${invoice.number}`,
              createdAt: payment.paidOn,
            });
          }
        }
      }
    }

    console.log('\n=== Demo credentials ===');
    console.log('Admin: admin@invoiceflow.test / admin123');
    console.log('Freelancer: alice@invoiceflow.test / freelancer123');
    console.log('Client: bob@invoiceflow.test / client123');
    console.log('\nDemo records are safe to seed repeatedly; existing records are kept.');
    console.log('Seed completed successfully!');
    process.exit(0);
  } catch (error) {
    console.error('Seed error:', error);
    process.exit(1);
  }
};

seed();
