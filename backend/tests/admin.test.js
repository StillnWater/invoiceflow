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
const { default: jwt } = await import('jsonwebtoken');

describe('Admin', () => {
  let adminToken;
  let adminId;
  let freelancerToken;
  let freelancerId;
  let clientToken;

  before(async () => {
    await mongoose.connect(process.env.MONGO_URI);
    await mongoose.connection.dropDatabase();

    const passwordHash = await bcrypt.hash('password123', 10);

    const admin = new User({ name: 'Admin', email: 'admin@test.com', passwordHash, role: 'ADMIN' });
    await admin.save();
    adminId = admin._id;
    adminToken = jwt.sign({ userId: adminId, role: 'ADMIN', tokenVersion: 0 }, process.env.JWT_SECRET);

    const freelancer = new User({ name: 'FL', email: 'fl@test.com', passwordHash, role: 'FREELANCER' });
    await freelancer.save();
    freelancerId = freelancer._id;
    freelancerToken = jwt.sign({ userId: freelancerId, role: 'FREELANCER', tokenVersion: 0 }, process.env.JWT_SECRET);

    const clientUser = new User({ name: 'CL', email: 'cl@test.com', passwordHash, role: 'CLIENT' });
    await clientUser.save();
    clientToken = jwt.sign({ userId: clientUser._id, role: 'CLIENT', tokenVersion: 0 }, process.env.JWT_SECRET);
  });

  after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.connection.close();
  });

  it('should return overview for admin', async () => {
    const res = await request(app)
      .get('/api/admin/overview')
      .set('Cookie', `token=${adminToken}`)
      .expect(200);

    assert.ok(Array.isArray(res.body.usersByRole));
    assert.ok(Array.isArray(res.body.invoicesByStatus));
    assert.strictEqual(typeof res.body.totalInvoiced, 'number');
    assert.strictEqual(typeof res.body.totalCollected, 'number');
  });

  it('should return 403 for freelancer and client', async () => {
    await request(app).get('/api/admin/overview').set('Cookie', `token=${freelancerToken}`).expect(403);
    await request(app).get('/api/admin/users').set('Cookie', `token=${clientToken}`).expect(403);
    await request(app).get('/api/admin/invoices').set('Cookie', `token=${freelancerToken}`).expect(403);
  });

  it('should list users with search and filters', async () => {
    const res = await request(app)
      .get('/api/admin/users?role=FREELANCER')
      .set('Cookie', `token=${adminToken}`)
      .expect(200);

    assert.strictEqual(res.body.total, 1);
    assert.strictEqual(res.body.users[0].email, 'fl@test.com');
    // passwordHash never returned
    assert.strictEqual(res.body.users[0].passwordHash, undefined);
  });

  it('should suspend a user and block their token immediately', async () => {
    const res = await request(app)
      .patch(`/api/admin/users/${freelancerId}/status`)
      .set('Cookie', `token=${adminToken}`)
      .send({ status: 'SUSPENDED' })
      .expect(200);

    assert.strictEqual(res.body.user.status, 'SUSPENDED');

    // Old token is now invalid (tokenVersion bumped)
    await request(app)
      .get('/api/auth/me')
      .set('Cookie', `token=${freelancerToken}`)
      .expect(401);
  });

  it('should reactivate a suspended user', async () => {
    const res = await request(app)
      .patch(`/api/admin/users/${freelancerId}/status`)
      .set('Cookie', `token=${adminToken}`)
      .send({ status: 'ACTIVE' })
      .expect(200);

    assert.strictEqual(res.body.user.status, 'ACTIVE');
  });

  it('should not let admin suspend self or another admin', async () => {
    // Self
    await request(app)
      .patch(`/api/admin/users/${adminId}/status`)
      .set('Cookie', `token=${adminToken}`)
      .send({ status: 'SUSPENDED' })
      .expect(400);

    // Another admin
    const otherAdmin = new User({
      name: 'Admin2', email: 'admin2@test.com',
      passwordHash: await bcrypt.hash('password123', 10), role: 'ADMIN',
    });
    await otherAdmin.save();

    await request(app)
      .patch(`/api/admin/users/${otherAdmin._id}/status`)
      .set('Cookie', `token=${adminToken}`)
      .send({ status: 'SUSPENDED' })
      .expect(400);
  });
});