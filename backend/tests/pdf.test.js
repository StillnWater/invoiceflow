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
const { default: jwt } = await import('jsonwebtoken');

describe('Invoice PDF', () => {
  let freelancerToken;
  let freelancerId;
  let clientId;
  let sentInvoiceId;

  before(async () => {
    await mongoose.connect(process.env.MONGO_URI);
    await mongoose.connection.dropDatabase();

    const passwordHash = await bcrypt.hash('password123', 10);
    const freelancer = new User({
      name: 'PDF Freelancer',
      email: 'pdf-freelancer@test.com',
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
      name: 'PDF Client',
      email: 'pdf-client@test.com',
    });
    await client.save();
    clientId = client._id;

    // Create and send an invoice
    const invRes = await request(app)
      .post('/api/invoices')
      .set('Cookie', `token=${freelancerToken}`)
      .send({
        clientId,
        items: [{ description: 'Design work', quantity: 2, unitPrice: 500 }],
        taxRate: 18,
        dueDate: new Date(Date.now() + 30 * 86400000).toISOString(),
      })
      .expect(201);
    sentInvoiceId = invRes.body.invoice._id;

    await request(app)
      .post(`/api/invoices/${sentInvoiceId}/send`)
      .set('Cookie', `token=${freelancerToken}`)
      .expect(200);
  });

  after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.connection.close();
  });

  it('should return a PDF with correct headers', async () => {
    const res = await request(app)
      .get(`/api/invoices/${sentInvoiceId}/pdf`)
      .set('Cookie', `token=${freelancerToken}`)
      .expect(200);

    assert.strictEqual(res.headers['content-type'], 'application/pdf');
    assert.ok(res.headers['content-disposition'].includes('.pdf'));
    // PDF magic bytes
    assert.ok(res.body.slice(0, 4).toString() === '%PDF');
    assert.ok(res.body.length > 500); // Non-trivial content
  });

  it('should deny another freelancer access', async () => {
    const other = new User({
      name: 'Other',
      email: 'pdf-other@test.com',
      passwordHash: await bcrypt.hash('password123', 10),
      role: 'FREELANCER',
    });
    await other.save();
    const otherToken = jwt.sign(
      { userId: other._id, role: 'FREELANCER', tokenVersion: 0 },
      process.env.JWT_SECRET
    );

    await request(app)
      .get(`/api/invoices/${sentInvoiceId}/pdf`)
      .set('Cookie', `token=${otherToken}`)
      .expect(403);
  });

  it('should deny CLIENT access to drafts', async () => {
    // Create a draft
    const invRes = await request(app)
      .post('/api/invoices')
      .set('Cookie', `token=${freelancerToken}`)
      .send({
        clientId,
        items: [{ description: 'Draft item', quantity: 1, unitPrice: 100 }],
        dueDate: new Date(Date.now() + 30 * 86400000).toISOString(),
      })
      .expect(201);

    // Create a client user linked to the client record
    const { Client: ClientModel } = await import('../src/models/client.model.js');
    const clientUser = new User({
      name: 'PDF Client User',
      email: 'pdf-client-user@test.com',
      passwordHash: await bcrypt.hash('password123', 10),
      role: 'CLIENT',
    });
    await clientUser.save();
    await ClientModel.updateOne({ _id: clientId }, { user: clientUser._id });

    const clientToken = jwt.sign(
      { userId: clientUser._id, role: 'CLIENT', tokenVersion: 0 },
      process.env.JWT_SECRET
    );

    // Draft: denied
    await request(app)
      .get(`/api/invoices/${invRes.body.invoice._id}/pdf`)
      .set('Cookie', `token=${clientToken}`)
      .expect(403);

    // Sent: allowed
    await request(app)
      .get(`/api/invoices/${sentInvoiceId}/pdf`)
      .set('Cookie', `token=${clientToken}`)
      .expect(200);
  });
});