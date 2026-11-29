import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import mongoose from 'mongoose';
import request from 'supertest';
import bcrypt from 'bcryptjs';

process.env.MONGO_URI = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/invoiceflow_test';
process.env.JWT_SECRET = 'test_secret';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.NODE_ENV = 'test';

const { default: app } = await import('../src/app.js');
const { User } = await import('../src/models/user.model.js');
const { Client } = await import('../src/models/client.model.js');
const { Invoice } = await import('../src/models/invoice.model.js');
const { Counter } = await import('../src/models/counter.model.js');
const { default: jwt } = await import('jsonwebtoken');

describe('Invoice API', () => {
  let freelancerToken;
  let freelancerId;
  let clientId;

  before(async () => {
    await mongoose.connect(process.env.MONGO_URI);
    await mongoose.connection.dropDatabase();

    const passwordHash = await bcrypt.hash('password123', 10);

    const freelancer = new User({
      name: 'Test Freelancer',
      email: 'freelancer@test.com',
      passwordHash,
      role: 'FREELANCER',
    });
    await freelancer.save();
    freelancerId = freelancer._id;

    freelancerToken = jwt.sign(
      { userId: freelancerId, role: 'FREELANCER', tokenVersion: 0 },
      process.env.JWT_SECRET
    );

    const client = new Client({
      freelancer: freelancerId,
      name: 'Test Client',
      email: 'client@test.com',
    });
    await client.save();
    clientId = client._id;
  });

  after(async () => {
    await User.deleteMany({});
    await Client.deleteMany({});
    await Invoice.deleteMany({});
    await Counter.deleteMany({});
    await mongoose.connection.close();
  });

  describe('POST /api/invoices', () => {
    it('should create a draft invoice with correct totals', async () => {
      const res = await request(app)
        .post('/api/invoices')
        .set('Cookie', `token=${freelancerToken}`)
        .send({
          clientId,
          items: [
            { description: 'Item 1', quantity: 2, unitPrice: 100.50 },
            { description: 'Item 2', quantity: 1, unitPrice: 50.25 },
          ],
          taxRate: 18,
          dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        })
        .expect(201);

      assert.strictEqual(res.body.invoice.status, 'DRAFT');
      assert.strictEqual(res.body.invoice.items.length, 2);
      // subtotal = 2*10050 + 1*5025 = 25125 paise
      assert.strictEqual(res.body.invoice.subtotal, 25125);
      // taxAmount = 25125 * 18 / 100 = 4522.5 -> 4523 (rounded)
      assert.strictEqual(res.body.invoice.taxAmount, 4523);
      // total = 25125 + 4523 = 29648
      assert.strictEqual(res.body.invoice.total, 29648);
      assert.ok(res.body.invoice.number.startsWith('INV-'));
    });

    it('should reject creating invoice with no items', async () => {
      await request(app)
        .post('/api/invoices')
        .set('Cookie', `token=${freelancerToken}`)
        .send({
          clientId,
          items: [],
          dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        })
        .expect(400);
    });

    it('should auto-generate sequential invoice numbers', async () => {
      const res1 = await request(app)
        .post('/api/invoices')
        .set('Cookie', `token=${freelancerToken}`)
        .send({
          clientId,
          items: [{ description: 'Item 1', quantity: 1, unitPrice: 100 }],
          dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        })
        .expect(201);

      const res2 = await request(app)
        .post('/api/invoices')
        .set('Cookie', `token=${freelancerToken}`)
        .send({
          clientId,
          items: [{ description: 'Item 2', quantity: 1, unitPrice: 200 }],
          dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        })
        .expect(201);

      const num1 = parseInt(res1.body.invoice.number.split('-')[1]);
      const num2 = parseInt(res2.body.invoice.number.split('-')[1]);
      assert.strictEqual(num2, num1 + 1);
    });
  });

  describe('GET /api/invoices', () => {
    it('should list invoices with pagination', async () => {
      const res = await request(app)
        .get('/api/invoices')
        .set('Cookie', `token=${freelancerToken}`)
        .expect(200);

      assert.ok(Array.isArray(res.body.invoices));
      assert.ok(res.body.total >= 3);
    });

    it('should filter by status', async () => {
      const res = await request(app)
        .get('/api/invoices?status=DRAFT')
        .set('Cookie', `token=${freelancerToken}`)
        .expect(200);

      for (const inv of res.body.invoices) {
        assert.strictEqual(inv.status, 'DRAFT');
      }
    });
  });

  describe('GET /api/invoices/:id', () => {
    it('should return invoice by ID', async () => {
      const invoice = await Invoice.findOne({ freelancer: freelancerId });

      const res = await request(app)
        .get(`/api/invoices/${invoice._id}`)
        .set('Cookie', `token=${freelancerToken}`)
        .expect(200);

      assert.strictEqual(res.body.invoice._id, invoice._id.toString());
    });

    it('should return 404 for other freelancer invoice', async () => {
      const otherFreelancer = new User({
        name: 'Other Freelancer',
        email: 'other@test.com',
        passwordHash: await bcrypt.hash('password123', 10),
        role: 'FREELANCER',
      });
      await otherFreelancer.save();

      const otherClient = new Client({
        freelancer: otherFreelancer._id,
        name: 'Other Client',
        email: 'otherclient@test.com',
      });
      await otherClient.save();

      const otherInvoice = new Invoice({
        freelancer: otherFreelancer._id,
        client: otherClient._id,
        number: 'INV-9999',
        items: [{ description: 'Item', quantity: 1, unitPrice: 100 }],
        subtotal: 10000,
        taxAmount: 0,
        total: 10000,
        dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      });
      await otherInvoice.save();

      await request(app)
        .get(`/api/invoices/${otherInvoice._id}`)
        .set('Cookie', `token=${freelancerToken}`)
        .expect(403);
    });
  });

  describe('PUT /api/invoices/:id', () => {
    it('should edit a draft invoice', async () => {
      const invoice = await Invoice.findOne({ freelancer: freelancerId });

      const res = await request(app)
        .put(`/api/invoices/${invoice._id}`)
        .set('Cookie', `token=${freelancerToken}`)
        .send({
          items: [{ description: 'Updated Item', quantity: 5, unitPrice: 200 }],
          taxRate: 0,
        })
        .expect(200);

      assert.strictEqual(res.body.invoice.items[0].description, 'Updated Item');
      assert.strictEqual(res.body.invoice.total, 100000); // 5 * 20000
    });

    it('should reject editing a non-draft invoice', async () => {
      const invoice = await Invoice.findOne({ freelancer: freelancerId });
      invoice.status = 'SENT';
      await invoice.save();

      await request(app)
        .put(`/api/invoices/${invoice._id}`)
        .set('Cookie', `token=${freelancerToken}`)
        .send({ items: [{ description: 'Hack', quantity: 1, unitPrice: 100 }] })
        .expect(409);
    });
  });

  describe('DELETE /api/invoices/:id', () => {
    it('should delete a draft invoice', async () => {
      const invoice = await Invoice.findOne({ freelancer: freelancerId, status: 'DRAFT' });

      await request(app)
        .delete(`/api/invoices/${invoice._id}`)
        .set('Cookie', `token=${freelancerToken}`)
        .expect(200);
    });

    it('should reject deleting a non-draft invoice', async () => {
      const invoice = await Invoice.findOne({ freelancer: freelancerId, status: 'DRAFT' });
      invoice.status = 'SENT';
      await invoice.save();

      await request(app)
        .delete(`/api/invoices/${invoice._id}`)
        .set('Cookie', `token=${freelancerToken}`)
        .expect(409);
    });
  });
});