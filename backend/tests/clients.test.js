import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import mongoose from 'mongoose';
import request from 'supertest';
import bcrypt from 'bcryptjs';

// Set env before importing app
process.env.MONGO_URI = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/invoiceflow_test';
process.env.JWT_SECRET = 'test_secret';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.NODE_ENV = 'test';

const { default: app } = await import('../src/app.js');
const { User } = await import('../src/models/user.model.js');
const { Client } = await import('../src/models/client.model.js');
const { default: jwt } = await import('jsonwebtoken');

describe('Client API', () => {
  let freelancerToken;
  let clientToken;
  let freelancerId;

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

    const clientUser = new User({
      name: 'Test Client',
      email: 'client@test.com',
      passwordHash: await bcrypt.hash('password123', 10),
      role: 'CLIENT',
    });
    await clientUser.save();

    clientToken = jwt.sign(
      { userId: clientUser._id, role: 'CLIENT', tokenVersion: 0 },
      process.env.JWT_SECRET
    );
  });

  after(async () => {
    await User.deleteMany({});
    await Client.deleteMany({});
    await mongoose.connection.close();
  });

  describe('POST /api/clients', () => {
    it('should create a client', async () => {
      const res = await request(app)
        .post('/api/clients')
        .set('Cookie', `token=${freelancerToken}`)
        .send({
          name: 'New Client',
          email: 'newclient@test.com',
          company: 'Test Company',
        })
        .expect(201);

      assert.strictEqual(res.body.client.name, 'New Client');
      assert.strictEqual(res.body.client.email, 'newclient@test.com');
    });

    it('should reject creating client with same email for same freelancer', async () => {
      await request(app)
        .post('/api/clients')
        .set('Cookie', `token=${freelancerToken}`)
        .send({ name: 'Another Client', email: 'newclient@test.com' })
        .expect(409);
    });

    it('should create client login when requested', async () => {
      const res = await request(app)
        .post('/api/clients')
        .set('Cookie', `token=${freelancerToken}`)
        .send({
          name: 'ClientWithLogin',
          email: 'withlogin@test.com',
          createLogin: true,
        })
        .expect(201);

      assert.ok(res.body.tempPassword);
      assert.ok(res.body.client.user);
    });
  });

  describe('GET /api/clients', () => {
    it('should list clients', async () => {
      const res = await request(app)
        .get('/api/clients')
        .set('Cookie', `token=${freelancerToken}`)
        .expect(200);

      assert.ok(Array.isArray(res.body.clients));
    });
  });

  describe('GET /api/clients/:id', () => {
    it('should return client by ID', async () => {
      const client = await Client.findOne({ freelancer: freelancerId });

      const res = await request(app)
        .get(`/api/clients/${client._id}`)
        .set('Cookie', `token=${freelancerToken}`)
        .expect(200);

      assert.strictEqual(res.body.client.email, client.email);
    });

    it('should return 404 for other freelancer client', async () => {
      const otherFreelancer = new User({
        name: 'Other Freelancer',
        email: 'other@test.com',
        passwordHash: await bcrypt.hash('password123', 10),
        role: 'FREELANCER',
      });
      await otherFreelancer.save();

      const client = new Client({
        freelancer: otherFreelancer._id,
        name: 'Other Client',
        email: 'otherclient@test.com',
      });
      await client.save();

      await request(app)
        .get(`/api/clients/${client._id}`)
        .set('Cookie', `token=${freelancerToken}`)
        .expect(404);
    });
  });

  describe('PATCH /api/clients/:id/archive', () => {
    it('should archive a client', async () => {
      const client = await Client.findOne({ freelancer: freelancerId });

      const res = await request(app)
        .patch(`/api/clients/${client._id}/archive`)
        .set('Cookie', `token=${freelancerToken}`)
        .send({ archived: true })
        .expect(200);

      assert.strictEqual(res.body.client.archived, true);
    });
  });
});